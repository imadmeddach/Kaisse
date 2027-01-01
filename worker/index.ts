import { Hono, type Context } from 'hono';
import {
  computeOrderHash,
  computeShiftHash,
  hashSecret,
  signJwt,
  verifyJwt,
  verifySecret,
  type JwtPayload,
} from './crypto';
import { ensureSeeded } from './seed';

type Role = 'owner' | 'manager' | 'cashier';

type Env = {
  Bindings: {
    DB: D1Database;
    ASSETS: Fetcher;
    KAISS_JWT_SECRET: string;
  };
  Variables: {
    user?: JwtPayload;
  };
};

const ROLE_PERMS: Record<Role, Set<string>> = {
  cashier: new Set(['shift.open', 'order.create', 'shift.close_own', 'customer.write']),
  manager: new Set([
    'shift.open',
    'order.create',
    'order.view_all',
    'order.discount',
    'order.refund',
    'shift.close_own',
    'shift.close_any',
    'customer.write',
    'customer.delete',
    'menu.manage',
    'store.configure',
    'user.manage_cashiers',
    'audit.view',
    'remote.access',
    'backup.trigger',
  ]),
  owner: new Set([
    'shift.open',
    'order.create',
    'order.view_all',
    'order.discount',
    'order.refund',
    'shift.close_own',
    'shift.close_any',
    'customer.write',
    'customer.delete',
    'menu.manage',
    'store.configure',
    'user.manage_cashiers',
    'user.manage_managers',
    'audit.view',
    'remote.access',
    'backup.trigger',
  ]),
};

function hasPerm(role: Role, perm: string): boolean {
  return ROLE_PERMS[role]?.has(perm) ?? false;
}

async function logAudit(
  db: D1Database,
  p: {
    userId?: number | null;
    approvedBy?: number | null;
    action: string;
    entityType?: string | null;
    entityId?: number | null;
    details?: Record<string, unknown> | null;
  },
) {
  await db
    .prepare(
      `INSERT INTO audit_logs (user_id, approved_by, action, entity_type, entity_id, details_json)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      p.userId ?? null,
      p.approvedBy ?? null,
      p.action,
      p.entityType ?? null,
      p.entityId ?? null,
      p.details ? JSON.stringify(p.details) : null,
    )
    .run();
}

async function verifySupervisorPin(db: D1Database, pin: string | undefined) {
  if (!pin) return null;
  const sups = await db
    .prepare(
      `SELECT id, full_name, role, pin_hash FROM users
       WHERE role IN ('owner', 'manager') AND is_active = 1 AND deleted_at IS NULL`,
    )
    .all<{ id: number; full_name: string; role: Role; pin_hash: string }>();
  for (const s of sups.results) {
    if (await verifySecret(pin, s.pin_hash)) {
      return { id: s.id, fullName: s.full_name, role: s.role };
    }
  }
  return null;
}

async function calcShiftTotals(db: D1Database, shiftId: number, openingCashCents: number) {
  const orderAgg = (await db
    .prepare(
      `SELECT
        COUNT(*) AS order_count,
        COALESCE(SUM(CASE WHEN order_type = 'sale' THEN total_cents ELSE 0 END), 0) AS gross_sales_cents,
        COALESCE(SUM(CASE WHEN order_type = 'refund' THEN ABS(total_cents) ELSE 0 END), 0) AS refunds_total_cents,
        COALESCE(SUM(CASE WHEN order_type = 'sale' THEN cash_paid_cents - change_cents ELSE 0 END), 0) AS cash_sales_cents,
        COALESCE(SUM(CASE WHEN order_type = 'sale' THEN card_paid_cents ELSE 0 END), 0) AS card_sales_cents,
        COALESCE(SUM(CASE WHEN order_type = 'refund' THEN ABS(cash_paid_cents) ELSE 0 END), 0) AS refunds_cash_cents,
        COALESCE(SUM(CASE WHEN order_type = 'refund' THEN ABS(card_paid_cents) ELSE 0 END), 0) AS refunds_card_cents
       FROM orders WHERE shift_id = ?`,
    )
    .bind(shiftId)
    .first<Record<string, number>>())!;

  const cashAgg = (await db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN type = 'cash_in' THEN amount_cents ELSE 0 END), 0) AS cash_in_cents,
        COALESCE(SUM(CASE WHEN type = 'cash_out' THEN amount_cents ELSE 0 END), 0) AS cash_out_cents
       FROM cash_movements WHERE shift_id = ?`,
    )
    .bind(shiftId)
    .first<{ cash_in_cents: number; cash_out_cents: number }>())!;

  const chargesAgg = (await db
    .prepare('SELECT COALESCE(SUM(amount_cents), 0) AS charges_cents FROM charges WHERE shift_id = ?')
    .bind(shiftId)
    .first<{ charges_cents: number }>())!;

  const totalOutCents = cashAgg.cash_out_cents + chargesAgg.charges_cents;
  const expectedCashCents =
    openingCashCents +
    orderAgg.cash_sales_cents +
    cashAgg.cash_in_cents -
    totalOutCents -
    orderAgg.refunds_cash_cents;

  return {
    orderCount: orderAgg.order_count,
    grossSalesCents: orderAgg.gross_sales_cents,
    netSalesCents: orderAgg.gross_sales_cents - orderAgg.refunds_total_cents,
    refundsTotalCents: orderAgg.refunds_total_cents,
    cashSalesCents: orderAgg.cash_sales_cents,
    cardSalesCents: orderAgg.card_sales_cents,
    refundsCashCents: orderAgg.refunds_cash_cents,
    refundsCardCents: orderAgg.refunds_card_cents,
    cashInCents: cashAgg.cash_in_cents,
    cashOutCents: totalOutCents,
    chargesCents: chargesAgg.charges_cents,
    expectedCashCents,
  };
}

async function verifyIntegrity(db: D1Database) {
  const ordersRes = await db
    .prepare(
      `SELECT id, receipt_number, order_type, total_cents, created_at, cashier_id, prev_hash, record_hash
       FROM orders ORDER BY id ASC`,
    )
    .all<{
      id: number;
      receipt_number: number;
      order_type: string;
      total_cents: number;
      created_at: string;
      cashier_id: number;
      prev_hash: string;
      record_hash: string;
    }>();

  let prevOrderHash = 'GENESIS';
  let expectedReceipt = 1;
  for (const o of ordersRes.results) {
    if (o.receipt_number !== expectedReceipt) {
      return {
        valid: false,
        checkedOrders: ordersRes.results.length,
        checkedShifts: 0,
        brokenAt: { type: 'order_gap', id: o.id, receiptNumber: o.receipt_number },
      };
    }
    const recomputed = await computeOrderHash({
      prevHash: prevOrderHash,
      receiptNumber: o.receipt_number,
      orderType: o.order_type,
      totalCents: o.total_cents,
      createdAt: o.created_at,
      cashierId: o.cashier_id,
    });
    if (o.prev_hash !== prevOrderHash || o.record_hash !== recomputed) {
      return {
        valid: false,
        checkedOrders: ordersRes.results.length,
        checkedShifts: 0,
        brokenAt: { type: 'order_hash', id: o.id, receiptNumber: o.receipt_number },
      };
    }
    prevOrderHash = o.record_hash;
    expectedReceipt += 1;
  }

  const shiftsRes = await db
    .prepare(
      `SELECT id, business_date, shift_number, expected_cash_cents, counted_cash_cents, closed_at, closed_by, prev_hash, record_hash
       FROM shifts WHERE status = 'closed' ORDER BY id ASC`,
    )
    .all<{
      id: number;
      business_date: string;
      shift_number: number;
      expected_cash_cents: number;
      counted_cash_cents: number;
      closed_at: string;
      closed_by: number;
      prev_hash: string;
      record_hash: string;
    }>();

  let prevShiftHash = 'GENESIS';
  for (const s of shiftsRes.results) {
    const recomputed = await computeShiftHash({
      prevHash: prevShiftHash,
      shiftId: s.id,
      businessDate: s.business_date,
      shiftNumber: s.shift_number,
      expectedCashCents: s.expected_cash_cents,
      countedCashCents: s.counted_cash_cents,
      closedAt: s.closed_at,
      closedBy: s.closed_by,
    });
    if (s.prev_hash !== prevShiftHash || s.record_hash !== recomputed) {
      return {
        valid: false,
        checkedOrders: ordersRes.results.length,
        checkedShifts: shiftsRes.results.length,
        brokenAt: { type: 'shift_hash', id: s.id },
      };
    }
    prevShiftHash = s.record_hash;
  }

  return {
    valid: true,
    checkedOrders: ordersRes.results.length,
    checkedShifts: shiftsRes.results.length,
    brokenAt: null,
  };
}

const app = new Hono<Env>();

app.use('/api/*', async (c, next) => {
  await ensureSeeded(c.env.DB);
  await next();
});

async function authGuard(c: Context<Env>): Promise<Response | null> {
  const header = c.req.header('Authorization');
  if (!header || !header.startsWith('Bearer ')) {
    return c.json({ error: 'Authentification requise.' }, 401);
  }
  const payload = await verifyJwt(header.slice(7).trim(), c.env.KAISS_JWT_SECRET);
  if (!payload) {
    return c.json({ error: 'Session expirée ou invalide.' }, 401);
  }
  const u = await c.env.DB.prepare('SELECT id, role, is_active, deleted_at FROM users WHERE id = ?')
    .bind(payload.sub)
    .first<{ id: number; role: Role; is_active: number; deleted_at: string | null }>();
  if (!u || u.is_active !== 1 || u.deleted_at) {
    return c.json({ error: 'Compte désactivé.' }, 401);
  }
  c.set('user', { ...payload, role: u.role });
  return null;
}

app.get('/api/health', (c) => c.json({ ok: true, service: 'kaiss-cloudflare-d1' }));

app.get('/api/settings/public', async (c) => {
  const s = await c.env.DB.prepare(
    `SELECT store_name, currency, locale, max_shifts_per_day, blind_closing, max_cash_diff_cents,
            max_cashier_discount_pct, direct_checkout, cashier_can_add_charges, receipt_footer
     FROM store_settings WHERE id = 1`,
  ).first();
  return c.json({ settings: s });
});

app.get('/api/auth/pos-users', async (c) => {
  const res = await c.env.DB.prepare(
    `SELECT id, full_name, username, role FROM users
     WHERE is_active = 1 AND deleted_at IS NULL
     ORDER BY CASE role WHEN 'cashier' THEN 1 WHEN 'manager' THEN 2 ELSE 3 END, full_name`,
  ).all();
  return c.json({ users: res.results });
});

app.post('/api/auth/pin-login', async (c) => {
  const { pin, userId } = await c.req.json<{ pin?: string; userId?: number }>();
  if (!pin) return c.json({ error: 'Code PIN requis.' }, 400);

  const res = userId
    ? await c.env.DB.prepare('SELECT * FROM users WHERE id = ? AND is_active = 1 AND deleted_at IS NULL')
        .bind(userId)
        .all()
    : await c.env.DB.prepare('SELECT * FROM users WHERE is_active = 1 AND deleted_at IS NULL').all();

  let matched: Record<string, unknown> | null = null;
  for (const row of res.results as Array<Record<string, unknown>>) {
    if (await verifySecret(pin, row.pin_hash as string)) {
      matched = row;
      break;
    }
  }
  if (!matched) {
    await logAudit(c.env.DB, { userId: userId ?? null, action: 'LOGIN_FAILED', entityType: 'auth' });
    return c.json({ error: 'Code PIN incorrect.' }, 401);
  }

  const token = await signJwt(
    {
      sub: matched.id as number,
      username: matched.username as string,
      fullName: matched.full_name as string,
      role: matched.role as Role,
    },
    c.env.KAISS_JWT_SECRET,
  );
  await logAudit(c.env.DB, { userId: matched.id as number, action: 'LOGIN_SUCCESS', entityType: 'auth' });
  return c.json({
    token,
    user: {
      id: matched.id,
      fullName: matched.full_name,
      username: matched.username,
      role: matched.role,
    },
  });
});

app.post('/api/auth/login', async (c) => {
  const { username, password } = await c.req.json<{ username?: string; password?: string }>();
  if (!username || !password) return c.json({ error: 'Identifiant et mot de passe requis.' }, 400);
  const user = await c.env.DB.prepare(
    'SELECT * FROM users WHERE username = ? AND is_active = 1 AND deleted_at IS NULL',
  )
    .bind(username.trim())
    .first<Record<string, unknown>>();

  if (!user || !(await verifySecret(password, user.password_hash as string | null))) {
    return c.json({ error: 'Identifiant ou mot de passe invalide.' }, 401);
  }
  const token = await signJwt(
    {
      sub: user.id as number,
      username: user.username as string,
      fullName: user.full_name as string,
      role: user.role as Role,
    },
    c.env.KAISS_JWT_SECRET,
  );
  return c.json({
    token,
    user: { id: user.id, fullName: user.full_name, username: user.username, role: user.role },
  });
});

// Protected routes middleware
app.use('/api/*', async (c, next) => {
  if (
    c.req.path === '/api/health' ||
    c.req.path === '/api/settings/public' ||
    c.req.path === '/api/auth/pos-users' ||
    c.req.path === '/api/auth/pin-login' ||
    c.req.path === '/api/auth/login'
  ) {
    return next();
  }
  const err = await authGuard(c);
  if (err) return err;
  return next();
});

// Shifts
app.get('/api/shifts/last-passation', async (c) => {
  const today = new Date().toISOString().slice(0, 10);
  const last = await c.env.DB.prepare(
    `SELECT id, shift_number, counted_cash_cents, closed_at FROM shifts
     WHERE business_date = ? AND status = 'closed' AND close_type = 'passation'
     ORDER BY id DESC LIMIT 1`,
  )
    .bind(today)
    .first();
  return c.json({ lastPassation: last ?? null });
});

app.get('/api/shifts/current', async (c) => {
  const shift = await c.env.DB.prepare(
    `SELECT s.*, u.full_name AS opened_by_name FROM shifts s
     JOIN users u ON u.id = s.opened_by WHERE s.status = 'open' ORDER BY s.id DESC LIMIT 1`,
  ).first<{ id: number; opening_cash_cents: number }>();
  if (!shift) return c.json({ shift: null });
  if (!hasPerm(c.get('user')!.role, 'order.view_all')) {
    return c.json({ shift });
  }
  const totals = await calcShiftTotals(c.env.DB, shift.id, shift.opening_cash_cents);
  return c.json({ shift, totals });
});

app.post('/api/shifts/open', async (c) => {
  const user = c.get('user')!;
  const { openingCashCents, overridePin } = await c.req.json<{
    openingCashCents?: number;
    overridePin?: string;
  }>();
  const existing = await c.env.DB.prepare(`SELECT id FROM shifts WHERE status = 'open' LIMIT 1`).first();
  if (existing) return c.json({ error: 'Un shift est déjà ouvert.' }, 409);

  const today = new Date().toISOString().slice(0, 10);
  const lastPass = await c.env.DB.prepare(
    `SELECT counted_cash_cents FROM shifts
     WHERE business_date = ? AND status = 'closed' AND close_type = 'passation' ORDER BY id DESC LIMIT 1`,
  )
    .bind(today)
    .first<{ counted_cash_cents: number }>();

  const effectiveCash =
    lastPass && !hasPerm(user.role, 'shift.close_any') ? lastPass.counted_cash_cents : openingCashCents;
  if (typeof effectiveCash !== 'number' || effectiveCash < 0) {
    return c.json({ error: 'Fond de caisse invalide.' }, 400);
  }

  const settings = (await c.env.DB.prepare('SELECT max_shifts_per_day FROM store_settings WHERE id = 1').first<{
    max_shifts_per_day: number;
  }>())!;
  const cntRow = (await c.env.DB.prepare('SELECT COUNT(*) AS cnt FROM shifts WHERE business_date = ?')
    .bind(today)
    .first<{ cnt: number }>())!;

  let approvedBy: number | null = null;
  if (settings.max_shifts_per_day > 0 && cntRow.cnt >= settings.max_shifts_per_day) {
    if (hasPerm(user.role, 'shift.close_any')) {
      approvedBy = user.sub;
    } else {
      const sup = await verifySupervisorPin(c.env.DB, overridePin);
      if (!sup) {
        return c.json(
          { error: 'Limite quotidienne atteinte. Code PIN Responsable requis.', requiresOverride: true },
          403,
        );
      }
      approvedBy = sup.id;
    }
  }

  const shiftNumber = cntRow.cnt + 1;
  const info = await c.env.DB.prepare(
    `INSERT INTO shifts (business_date, shift_number, status, opened_by, opening_cash_cents, approved_by)
     VALUES (?, ?, 'open', ?, ?, ?)`,
  )
    .bind(today, shiftNumber, user.sub, effectiveCash, approvedBy)
    .run();
  const shift = await c.env.DB.prepare('SELECT * FROM shifts WHERE id = ?')
    .bind(info.meta.last_row_id)
    .first();
  return c.json({ shift }, 201);
});

app.post('/api/shifts/:id/passation', async (c) => {
  const user = c.get('user')!;
  const shiftId = Number(c.req.param('id'));
  const { countedCashCents, closingNote } = await c.req.json<{
    countedCashCents?: number;
    closingNote?: string;
  }>();
  if (typeof countedCashCents !== 'number' || countedCashCents < 0) {
    return c.json({ error: 'Fond de caisse transmis invalide.' }, 400);
  }
  const shift = await c.env.DB.prepare('SELECT * FROM shifts WHERE id = ?')
    .bind(shiftId)
    .first<{ id: number; status: string; business_date: string; shift_number: number; opening_cash_cents: number }>();
  if (!shift || shift.status !== 'open') return c.json({ error: 'Shift introuvable ou clôturé.' }, 400);

  const totals = await calcShiftTotals(c.env.DB, shift.id, shift.opening_cash_cents);
  const diff = countedCashCents - totals.expectedCashCents;
  const lastClosed = await c.env.DB.prepare(
    `SELECT record_hash FROM shifts WHERE status = 'closed' AND record_hash IS NOT NULL ORDER BY id DESC LIMIT 1`,
  ).first<{ record_hash: string }>();
  const prevHash = lastClosed?.record_hash ?? 'GENESIS';
  const closedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const recordHash = await computeShiftHash({
    prevHash,
    shiftId: shift.id,
    businessDate: shift.business_date,
    shiftNumber: shift.shift_number,
    expectedCashCents: totals.expectedCashCents,
    countedCashCents,
    closedAt,
    closedBy: user.sub,
  });

  await c.env.DB.prepare(
    `UPDATE shifts SET status = 'closed', close_type = 'passation', closed_by = ?, closed_at = ?,
     expected_cash_cents = ?, counted_cash_cents = ?, difference_cents = ?, closing_note = ?,
     prev_hash = ?, record_hash = ? WHERE id = ? AND status = 'open'`,
  )
    .bind(
      user.sub,
      closedAt,
      totals.expectedCashCents,
      countedCashCents,
      diff,
      closingNote?.trim() || null,
      prevHash,
      recordHash,
      shift.id,
    )
    .run();

  await logAudit(c.env.DB, {
    userId: user.sub,
    action: 'SHIFT_PASSATION',
    entityType: 'shift',
    entityId: shift.id,
    details: { handedOverCashCents: countedCashCents, expectedCashCents: totals.expectedCashCents, differenceCents: diff },
  });

  return c.json({ ok: true, shiftNumber: shift.shift_number, handedOverCashCents: countedCashCents });
});

app.get('/api/shifts/:id/x-report', async (c) => {
  if (!hasPerm(c.get('user')!.role, 'order.view_all')) return c.json({ error: 'Accès refusé.' }, 403);
  const shiftId = Number(c.req.param('id'));
  const shift = await c.env.DB.prepare('SELECT * FROM shifts WHERE id = ?')
    .bind(shiftId)
    .first<{ id: number; opening_cash_cents: number }>();
  if (!shift) return c.json({ error: 'Shift introuvable.' }, 404);
  const totals = await calcShiftTotals(c.env.DB, shift.id, shift.opening_cash_cents);
  return c.json({ shift, totals });
});

app.post('/api/shifts/:id/close', async (c) => {
  const user = c.get('user')!;
  if (!hasPerm(user.role, 'shift.close_any')) return c.json({ error: 'Accès refusé.' }, 403);
  const shiftId = Number(c.req.param('id'));
  const { countedCashCents, closingNote } = await c.req.json<{
    countedCashCents?: number;
    closingNote?: string;
  }>();
  if (typeof countedCashCents !== 'number' || countedCashCents < 0) {
    return c.json({ error: 'Montant invalide.' }, 400);
  }
  const shift = await c.env.DB.prepare('SELECT * FROM shifts WHERE id = ?')
    .bind(shiftId)
    .first<{ id: number; status: string; business_date: string; shift_number: number; opening_cash_cents: number }>();
  if (!shift || shift.status !== 'open') return c.json({ error: 'Shift introuvable ou clôturé.' }, 400);

  const totals = await calcShiftTotals(c.env.DB, shift.id, shift.opening_cash_cents);
  const diff = countedCashCents - totals.expectedCashCents;
  const lastClosed = await c.env.DB.prepare(
    `SELECT record_hash FROM shifts WHERE status = 'closed' AND record_hash IS NOT NULL ORDER BY id DESC LIMIT 1`,
  ).first<{ record_hash: string }>();
  const prevHash = lastClosed?.record_hash ?? 'GENESIS';
  const closedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const recordHash = await computeShiftHash({
    prevHash,
    shiftId: shift.id,
    businessDate: shift.business_date,
    shiftNumber: shift.shift_number,
    expectedCashCents: totals.expectedCashCents,
    countedCashCents,
    closedAt,
    closedBy: user.sub,
  });

  await c.env.DB.prepare(
    `UPDATE shifts SET status = 'closed', close_type = 'cloture', closed_by = ?, closed_at = ?,
     approved_by = ?, expected_cash_cents = ?, counted_cash_cents = ?, difference_cents = ?,
     closing_note = ?, prev_hash = ?, record_hash = ? WHERE id = ? AND status = 'open'`,
  )
    .bind(
      user.sub,
      closedAt,
      user.sub,
      totals.expectedCashCents,
      countedCashCents,
      diff,
      closingNote?.trim() || null,
      prevHash,
      recordHash,
      shift.id,
    )
    .run();

  await logAudit(c.env.DB, {
    userId: user.sub,
    approvedBy: user.sub,
    action: 'SHIFT_CLOSE',
    entityType: 'shift',
    entityId: shift.id,
    details: { expectedCashCents: totals.expectedCashCents, countedCashCents, differenceCents: diff },
  });

  const closedShift = await c.env.DB.prepare('SELECT * FROM shifts WHERE id = ?').bind(shift.id).first();
  return c.json({ shift: closedShift, totals, telegramBackup: { sent: false } });
});

app.get('/api/shifts', async (c) => {
  if (!hasPerm(c.get('user')!.role, 'order.view_all')) return c.json({ error: 'Accès refusé.' }, 403);
  const res = await c.env.DB.prepare(
    `SELECT s.*, uo.full_name AS opened_by_name, uc.full_name AS closed_by_name
     FROM shifts s JOIN users uo ON uo.id = s.opened_by LEFT JOIN users uc ON uc.id = s.closed_by
     ORDER BY s.id DESC LIMIT 40`,
  ).all();
  return c.json({ shifts: res.results });
});

// Charges
app.get('/api/charges/types', async (c) => {
  const res = await c.env.DB.prepare('SELECT * FROM charge_types WHERE is_active = 1 ORDER BY id ASC').all();
  return c.json({ types: res.results });
});

app.post('/api/charges', async (c) => {
  const user = c.get('user')!;
  const settings = (await c.env.DB.prepare('SELECT cashier_can_add_charges FROM store_settings WHERE id = 1').first<{
    cashier_can_add_charges: number;
  }>())!;
  const isSup = hasPerm(user.role, 'order.view_all');
  if (!isSup && settings.cashier_can_add_charges !== 1) {
    return c.json({ error: 'Saisie des charges désactivée pour les caissiers.' }, 403);
  }
  const { chargeTypeId, amountCents, note } = await c.req.json<{
    chargeTypeId?: number;
    amountCents?: number;
    note?: string;
  }>();
  if (!chargeTypeId || typeof amountCents !== 'number' || amountCents <= 0) {
    return c.json({ error: 'Données de charge invalides.' }, 400);
  }
  const ct = await c.env.DB.prepare('SELECT id, name FROM charge_types WHERE id = ? AND is_active = 1')
    .bind(chargeTypeId)
    .first<{ id: number; name: string }>();
  if (!ct) return c.json({ error: 'Type de charge introuvable.' }, 404);
  const openShift = await c.env.DB.prepare(`SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`).first<{
    id: number;
  }>();
  if (!openShift && !isSup) return c.json({ error: 'Aucun shift ouvert.' }, 400);

  const info = await c.env.DB.prepare(
    `INSERT INTO charges (shift_id, charge_type_id, charge_name_snapshot, amount_cents, note, created_by)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(openShift?.id ?? null, ct.id, ct.name, amountCents, note?.trim() || null, user.sub)
    .run();
  await logAudit(c.env.DB, {
    userId: user.sub,
    action: 'CHARGE_CREATE',
    entityType: 'charge',
    entityId: info.meta.last_row_id,
    details: { chargeType: ct.name, amountCents },
  });
  const charge = await c.env.DB.prepare('SELECT * FROM charges WHERE id = ?').bind(info.meta.last_row_id).first();
  return c.json({ charge }, 201);
});

// Orders
app.post('/api/orders', async (c) => {
  const user = c.get('user')!;
  const body = await c.req.json<{
    shiftId?: number;
    customerId?: number | null;
    items?: Array<{ productId: number; quantity: number; note?: string }>;
    discountCents?: number;
    paymentMethod?: 'cash' | 'card' | 'mixed';
    cashPaidCents?: number;
    cardPaidCents?: number;
    note?: string;
    overridePin?: string;
  }>();

  if (!Array.isArray(body.items) || body.items.length === 0) return c.json({ error: 'Le panier est vide.' }, 400);
  const shift = await c.env.DB.prepare(`SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`).first<{
    id: number;
  }>();
  if (!shift) return c.json({ error: 'Aucun shift ouvert.' }, 400);

  let subtotalCents = 0;
  const resolved: Array<{
    productId: number;
    name: string;
    unitPriceCents: number;
    quantity: number;
    lineTotalCents: number;
    note: string | null;
  }> = [];

  for (const it of body.items) {
    const prod = await c.env.DB.prepare(
      'SELECT id, name, price_cents, is_active, deleted_at FROM products WHERE id = ?',
    )
      .bind(it.productId)
      .first<{ id: number; name: string; price_cents: number; is_active: number; deleted_at: string | null }>();
    if (!prod || prod.deleted_at || prod.is_active !== 1) {
      return c.json({ error: `Produit introuvable (ID ${it.productId}).` }, 400);
    }
    const line = prod.price_cents * it.quantity;
    subtotalCents += line;
    resolved.push({
      productId: prod.id,
      name: prod.name,
      unitPriceCents: prod.price_cents,
      quantity: it.quantity,
      lineTotalCents: line,
      note: it.note?.trim() || null,
    });
  }

  const discountCents = body.discountCents ?? 0;
  const totalCents = subtotalCents - discountCents;
  const cashPaid = body.cashPaidCents ?? 0;
  const cardPaid = body.cardPaidCents ?? 0;
  if (cashPaid + cardPaid < totalCents) return c.json({ error: 'Montant insuffisant.' }, 400);
  const changeCents = body.paymentMethod === 'card' ? 0 : Math.max(0, cashPaid + cardPaid - totalCents);

  await c.env.DB.prepare('UPDATE receipt_counter SET last_number = last_number + 1 WHERE id = 1').run();
  const { last_number: receiptNumber } = (await c.env.DB.prepare(
    'SELECT last_number FROM receipt_counter WHERE id = 1',
  ).first<{ last_number: number }>())!;
  const lastOrder = await c.env.DB.prepare('SELECT record_hash FROM orders ORDER BY id DESC LIMIT 1').first<{
    record_hash: string;
  }>();
  const prevHash = lastOrder?.record_hash ?? 'GENESIS';
  const createdAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const recordHash = await computeOrderHash({
    prevHash,
    receiptNumber,
    orderType: 'sale',
    totalCents,
    createdAt,
    cashierId: user.sub,
  });

  const ordInfo = await c.env.DB.prepare(
    `INSERT INTO orders (
      receipt_number, order_type, shift_id, cashier_id, customer_id,
      subtotal_cents, discount_cents, total_cents, cash_paid_cents, card_paid_cents, change_cents,
      payment_method, note, created_at, prev_hash, record_hash
    ) VALUES (?, 'sale', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      receiptNumber,
      shift.id,
      user.sub,
      body.customerId ?? null,
      subtotalCents,
      discountCents,
      totalCents,
      cashPaid,
      cardPaid,
      changeCents,
      body.paymentMethod ?? 'cash',
      body.note?.trim() || null,
      createdAt,
      prevHash,
      recordHash,
    )
    .run();

  const orderId = ordInfo.meta.last_row_id;
  const itemStmt = c.env.DB.prepare(
    `INSERT INTO order_items (order_id, product_id, product_name_snapshot, unit_price_cents, quantity, line_total_cents, note)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  await c.env.DB.batch(
    resolved.map((r) => itemStmt.bind(orderId, r.productId, r.name, r.unitPriceCents, r.quantity, r.lineTotalCents, r.note)),
  );

  const order = await c.env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
  const items = (await c.env.DB.prepare('SELECT * FROM order_items WHERE order_id = ?').bind(orderId).all()).results;
  return c.json({ order, items }, 201);
});

app.post('/api/orders/report-error', async (c) => {
  const user = c.get('user')!;
  const { receiptNumber, errorType, details, overridePin } = await c.req.json<{
    receiptNumber?: number;
    errorType?: string;
    details?: string;
    overridePin?: string;
  }>();
  if (!receiptNumber || !errorType) return c.json({ error: 'Ticket et motif requis.' }, 400);

  const orig = await c.env.DB.prepare('SELECT * FROM orders WHERE receipt_number = ?')
    .bind(receiptNumber)
    .first<Record<string, unknown>>();
  if (!orig) return c.json({ error: `Ticket #${receiptNumber} introuvable.` }, 404);
  if (orig.order_type === 'refund') return c.json({ error: 'Ticket déjà un avoir.' }, 400);

  const openShift = await c.env.DB.prepare(`SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`).first<{
    id: number;
  }>();
  if (!openShift) return c.json({ error: 'Aucun shift ouvert.' }, 400);

  let approvedBy: number | null = null;
  if (hasPerm(user.role, 'order.refund')) {
    approvedBy = user.sub;
  } else {
    const sup = await verifySupervisorPin(c.env.DB, overridePin);
    if (!sup) {
      return c.json({ error: 'Code PIN Responsable requis.', requiresOverride: true }, 403);
    }
    approvedBy = sup.id;
  }

  await c.env.DB.prepare('UPDATE receipt_counter SET last_number = last_number + 1 WHERE id = 1').run();
  const { last_number: newNum } = (await c.env.DB.prepare('SELECT last_number FROM receipt_counter WHERE id = 1').first<{
    last_number: number;
  }>())!;
  const lastOrd = await c.env.DB.prepare('SELECT record_hash FROM orders ORDER BY id DESC LIMIT 1').first<{
    record_hash: string;
  }>();
  const prevHash = lastOrd?.record_hash ?? 'GENESIS';
  const createdAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const totalCents = -(orig.total_cents as number);
  const recordHash = await computeOrderHash({
    prevHash,
    receiptNumber: newNum,
    orderType: 'refund',
    totalCents,
    createdAt,
    cashierId: user.sub,
  });
  const netCash = (orig.cash_paid_cents as number) - (orig.change_cents as number);

  const info = await c.env.DB.prepare(
    `INSERT INTO orders (
      receipt_number, order_type, parent_order_id, shift_id, cashier_id, approved_by,
      subtotal_cents, discount_cents, total_cents, cash_paid_cents, card_paid_cents, change_cents,
      payment_method, note, created_at, prev_hash, record_hash
    ) VALUES (?, 'refund', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
  )
    .bind(
      newNum,
      orig.id,
      openShift.id,
      user.sub,
      approvedBy,
      -(orig.subtotal_cents as number),
      -(orig.discount_cents as number),
      totalCents,
      -netCash,
      -(orig.card_paid_cents as number),
      orig.payment_method,
      `Erreur #${receiptNumber}: ${errorType}${details ? ` — ${details}` : ''}`,
      createdAt,
      prevHash,
      recordHash,
    )
    .run();

  await logAudit(c.env.DB, {
    userId: user.sub,
    approvedBy,
    action: 'ORDER_ERROR_REPORT',
    entityType: 'order',
    entityId: info.meta.last_row_id,
    details: { originalReceiptNumber: receiptNumber, errorType },
  });

  const order = await c.env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(info.meta.last_row_id).first();
  return c.json({ order }, 201);
});

app.get('/api/orders', async (c) => {
  if (!hasPerm(c.get('user')!.role, 'order.view_all')) return c.json({ error: 'Accès refusé.' }, 403);
  const res = await c.env.DB.prepare(
    `SELECT o.*, u.full_name AS cashier_name,
            EXISTS(SELECT 1 FROM orders r WHERE r.parent_order_id = o.id AND r.order_type = 'refund') AS is_refunded
     FROM orders o JOIN users u ON u.id = o.cashier_id ORDER BY o.id DESC LIMIT 100`,
  ).all();
  return c.json({ orders: res.results });
});

// Menu, Customers, Users
app.get('/api/menu/categories', async (c) => {
  const res = await c.env.DB.prepare('SELECT * FROM categories WHERE deleted_at IS NULL ORDER BY sort_order ASC').all();
  return c.json({ categories: res.results });
});

app.post('/api/menu/categories', async (c) => {
  if (!hasPerm(c.get('user')!.role, 'menu.manage')) return c.json({ error: 'Accès refusé.' }, 403);
  const { name, color = '#2563EB' } = await c.req.json<{ name?: string; color?: string }>();
  if (!name?.trim()) return c.json({ error: 'Nom requis.' }, 400);
  const info = await c.env.DB.prepare('INSERT INTO categories (name, color) VALUES (?, ?)')
    .bind(name.trim(), color)
    .run();
  const category = await c.env.DB.prepare('SELECT * FROM categories WHERE id = ?').bind(info.meta.last_row_id).first();
  return c.json({ category }, 201);
});

app.get('/api/menu/products', async (c) => {
  const res = await c.env.DB.prepare(
    `SELECT p.*, c.name AS category_name, c.color AS category_color
     FROM products p LEFT JOIN categories c ON c.id = p.category_id
     WHERE p.deleted_at IS NULL AND p.is_active = 1
     ORDER BY c.sort_order ASC, p.name ASC`,
  ).all();
  return c.json({ products: res.results });
});

app.post('/api/menu/products', async (c) => {
  if (!hasPerm(c.get('user')!.role, 'menu.manage')) return c.json({ error: 'Accès refusé.' }, 403);
  const { categoryId, name, sku, priceCents } = await c.req.json<{
    categoryId?: number | null;
    name?: string;
    sku?: string;
    priceCents?: number;
  }>();
  if (!name?.trim() || typeof priceCents !== 'number') return c.json({ error: 'Données invalides.' }, 400);
  const info = await c.env.DB.prepare(
    'INSERT INTO products (category_id, name, sku, price_cents) VALUES (?, ?, ?, ?)',
  )
    .bind(categoryId ?? null, name.trim(), sku?.trim() || null, priceCents)
    .run();
  const product = await c.env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(info.meta.last_row_id).first();
  return c.json({ product }, 201);
});

app.delete('/api/menu/products/:id', async (c) => {
  if (!hasPerm(c.get('user')!.role, 'menu.manage')) return c.json({ error: 'Accès refusé.' }, 403);
  await c.env.DB.prepare(`UPDATE products SET deleted_at = datetime('now'), is_active = 0 WHERE id = ?`)
    .bind(Number(c.req.param('id')))
    .run();
  return c.json({ deleted: true });
});

app.get('/api/customers', async (c) => {
  const res = await c.env.DB.prepare('SELECT * FROM customers WHERE deleted_at IS NULL ORDER BY full_name ASC').all();
  return c.json({ customers: res.results });
});

app.post('/api/customers', async (c) => {
  const { fullName, phone, notes } = await c.req.json<{ fullName?: string; phone?: string; notes?: string }>();
  if (!fullName?.trim()) return c.json({ error: 'Nom requis.' }, 400);
  const info = await c.env.DB.prepare(
    'INSERT INTO customers (full_name, phone, notes, created_by) VALUES (?, ?, ?, ?)',
  )
    .bind(fullName.trim(), phone?.trim() || null, notes?.trim() || null, c.get('user')!.sub)
    .run();
  const customer = await c.env.DB.prepare('SELECT * FROM customers WHERE id = ?').bind(info.meta.last_row_id).first();
  return c.json({ customer }, 201);
});

app.delete('/api/customers/:id', async (c) => {
  if (!hasPerm(c.get('user')!.role, 'customer.delete')) return c.json({ error: 'Accès refusé.' }, 403);
  await c.env.DB.prepare(`UPDATE customers SET deleted_at = datetime('now'), deleted_by = ? WHERE id = ?`)
    .bind(c.get('user')!.sub, Number(c.req.param('id')))
    .run();
  return c.json({ deleted: true });
});

app.get('/api/users', async (c) => {
  if (!hasPerm(c.get('user')!.role, 'user.manage_cashiers')) return c.json({ error: 'Accès refusé.' }, 403);
  const res = await c.env.DB.prepare(
    'SELECT id, full_name, username, role, is_active, created_at FROM users WHERE deleted_at IS NULL',
  ).all();
  return c.json({ users: res.results });
});

app.post('/api/users', async (c) => {
  const actor = c.get('user')!;
  if (!hasPerm(actor.role, 'user.manage_cashiers')) return c.json({ error: 'Accès refusé.' }, 403);
  const { fullName, username, role, pin, password } = await c.req.json<{
    fullName?: string;
    username?: string;
    role?: Role;
    pin?: string;
    password?: string;
  }>();
  if (!fullName || !username || !role || !pin) return c.json({ error: 'Champs requis.' }, 400);
  if (role !== 'cashier' && !hasPerm(actor.role, 'user.manage_managers')) {
    return c.json({ error: 'Réservé au Propriétaire.' }, 403);
  }
  const pinHash = await hashSecret(pin);
  const passHash = password ? await hashSecret(password) : null;
  const info = await c.env.DB.prepare(
    'INSERT INTO users (full_name, username, role, password_hash, pin_hash, is_active) VALUES (?, ?, ?, ?, ?, 1)',
  )
    .bind(fullName.trim(), username.trim().toLowerCase(), role, passHash, pinHash)
    .run();
  const user = await c.env.DB.prepare(
    'SELECT id, full_name, username, role, is_active, created_at FROM users WHERE id = ?',
  )
    .bind(info.meta.last_row_id)
    .first();
  return c.json({ user }, 201);
});

// Governance
app.get('/api/settings', async (c) => {
  const settings = await c.env.DB.prepare('SELECT * FROM store_settings WHERE id = 1').first();
  return c.json({ settings });
});

app.put('/api/settings', async (c) => {
  if (!hasPerm(c.get('user')!.role, 'store.configure')) return c.json({ error: 'Accès refusé.' }, 403);
  const b = await c.req.json<Record<string, unknown>>();
  await c.env.DB.prepare(
    `UPDATE store_settings SET
      store_name = COALESCE(?, store_name),
      currency = COALESCE(?, currency),
      max_shifts_per_day = COALESCE(?, max_shifts_per_day),
      blind_closing = COALESCE(?, blind_closing),
      max_cash_diff_cents = COALESCE(?, max_cash_diff_cents),
      direct_checkout = COALESCE(?, direct_checkout),
      cashier_can_add_charges = COALESCE(?, cashier_can_add_charges),
      receipt_footer = COALESCE(?, receipt_footer),
      telegram_bot_token = COALESCE(?, telegram_bot_token),
      telegram_chat_id = COALESCE(?, telegram_chat_id),
      updated_at = datetime('now')
     WHERE id = 1`,
  )
    .bind(
      (b.storeName as string) ?? null,
      (b.currency as string) ?? null,
      (b.maxShiftsPerDay as number) ?? null,
      (b.blindClosing as number) ?? null,
      (b.maxCashDiffCents as number) ?? null,
      (b.directCheckout as number) ?? null,
      (b.cashierCanAddCharges as number) ?? null,
      (b.receiptFooter as string) ?? null,
      (b.telegramBotToken as string) ?? null,
      (b.telegramChatId as string) ?? null,
    )
    .run();
  const settings = await c.env.DB.prepare('SELECT * FROM store_settings WHERE id = 1').first();
  return c.json({ settings });
});

app.get('/api/dashboard/summary', async (c) => {
  if (!hasPerm(c.get('user')!.role, 'remote.access')) return c.json({ error: 'Accès refusé.' }, 403);
  const today = new Date().toISOString().slice(0, 10);
  const todayStats = await c.env.DB.prepare(
    `SELECT
      COUNT(CASE WHEN order_type = 'sale' THEN 1 END) AS sale_count,
      COUNT(CASE WHEN order_type = 'refund' THEN 1 END) AS refund_count,
      COALESCE(SUM(CASE WHEN order_type = 'sale' THEN total_cents ELSE 0 END), 0) AS gross_sales_cents,
      COALESCE(SUM(total_cents), 0) AS net_sales_cents,
      COALESCE(SUM(cash_paid_cents - change_cents), 0) AS cash_total_cents,
      COALESCE(SUM(card_paid_cents), 0) AS card_total_cents
     FROM orders WHERE substr(created_at, 1, 10) = ?`,
  )
    .bind(today)
    .first();

  const activeShift = await c.env.DB.prepare(
    `SELECT s.*, u.full_name AS opened_by_name FROM shifts s
     JOIN users u ON u.id = s.opened_by WHERE s.status = 'open' ORDER BY s.id DESC LIMIT 1`,
  ).first<{ id: number; opening_cash_cents: number }>();

  const activeTotals = activeShift
    ? await calcShiftTotals(c.env.DB, activeShift.id, activeShift.opening_cash_cents)
    : null;
  const integrity = await verifyIntegrity(c.env.DB);
  return c.json({
    date: today,
    todayStats,
    activeShift: activeShift ? { ...activeShift, totals: activeTotals } : null,
    integrity,
  });
});

app.get('/api/audit-logs', async (c) => {
  if (!hasPerm(c.get('user')!.role, 'audit.view')) return c.json({ error: 'Accès refusé.' }, 403);
  const res = await c.env.DB.prepare(
    `SELECT a.*, u.full_name AS user_name, ap.full_name AS approved_by_name
     FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN users ap ON ap.id = a.approved_by
     ORDER BY a.id DESC LIMIT 100`,
  ).all();
  return c.json({ logs: res.results });
});

app.get('/api/integrity/verify', async (c) => {
  const result = await verifyIntegrity(c.env.DB);
  return c.json(result);
});

app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
