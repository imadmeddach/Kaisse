import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  requireAuth,
  requirePermission,
  verifySupervisorPin,
  hasPermission,
  type AuthedRequest,
} from '../middleware/auth.js';
import { computeShiftHash } from '../utils/crypto.js';
import { logAudit } from '../utils/audit.js';
import { sendTelegramZReport } from '../utils/telegram.js';

interface ShiftRow {
  id: number;
  business_date: string;
  shift_number: number;
  status: 'open' | 'closed';
  opened_by: number;
  opened_at: string;
  opening_cash_cents: number;
  closed_by: number | null;
  closed_at: string | null;
  approved_by: number | null;
  expected_cash_cents: number | null;
  counted_cash_cents: number | null;
  difference_cents: number | null;
  closing_note: string | null;
  close_type: 'passation' | 'cloture';
  prev_hash: string | null;
  record_hash: string | null;
}

function getTodayDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function calculateShiftTotals(db: DatabaseSync, shiftId: number, openingCashCents: number) {
  const orderAgg = db
    .prepare(
      `SELECT
        COUNT(*) AS order_count,
        COALESCE(SUM(CASE WHEN order_type = 'sale' THEN total_cents ELSE 0 END), 0) AS gross_sales_cents,
        COALESCE(SUM(CASE WHEN order_type = 'refund' THEN ABS(total_cents) ELSE 0 END), 0) AS refunds_total_cents,
        COALESCE(SUM(CASE WHEN order_type = 'sale' THEN cash_paid_cents - change_cents ELSE 0 END), 0) AS cash_sales_cents,
        COALESCE(SUM(CASE WHEN order_type = 'sale' THEN card_paid_cents ELSE 0 END), 0) AS card_sales_cents,
        COALESCE(SUM(CASE WHEN order_type = 'refund' THEN ABS(cash_paid_cents) ELSE 0 END), 0) AS refunds_cash_cents,
        COALESCE(SUM(CASE WHEN order_type = 'refund' THEN ABS(card_paid_cents) ELSE 0 END), 0) AS refunds_card_cents
       FROM orders
       WHERE shift_id = ?`,
    )
    .get(shiftId) as {
    order_count: number;
    gross_sales_cents: number;
    refunds_total_cents: number;
    cash_sales_cents: number;
    card_sales_cents: number;
    refunds_cash_cents: number;
    refunds_card_cents: number;
  };

  const cashAgg = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN type = 'cash_in' THEN amount_cents ELSE 0 END), 0) AS cash_in_cents,
        COALESCE(SUM(CASE WHEN type = 'cash_out' THEN amount_cents ELSE 0 END), 0) AS cash_out_cents
       FROM cash_movements
       WHERE shift_id = ?`,
    )
    .get(shiftId) as { cash_in_cents: number; cash_out_cents: number };

  const chargesAgg = db
    .prepare(`SELECT COALESCE(SUM(amount_cents), 0) AS charges_cents FROM charges WHERE shift_id = ?`)
    .get(shiftId) as { charges_cents: number };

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

export function createShiftsRouter(db: DatabaseSync): Router {
  const router = Router();
  router.use(requireAuth(db));

  // Get last passation fond de caisse for today (to prefill/enforce next shift opening)
  router.get('/last-passation', (_req, res) => {
    const today = getTodayDate();
    const last = db
      .prepare(
        `SELECT id, shift_number, counted_cash_cents, closed_at
         FROM shifts
         WHERE business_date = ? AND status = 'closed' AND close_type = 'passation'
         ORDER BY id DESC
         LIMIT 1`,
      )
      .get(today) as
      | { id: number; shift_number: number; counted_cash_cents: number; closed_at: string }
      | undefined;
    return res.json({ lastPassation: last ?? null });
  });

  // Get currently open shift (totals hidden from cashiers!)
  router.get('/current', (req: AuthedRequest, res) => {
    const shift = db
      .prepare(
        `SELECT s.*, u.full_name AS opened_by_name
         FROM shifts s
         JOIN users u ON u.id = s.opened_by
         WHERE s.status = 'open'
         ORDER BY s.id DESC
         LIMIT 1`,
      )
      .get() as (ShiftRow & { opened_by_name: string }) | undefined;

    if (!shift) {
      return res.json({ shift: null });
    }

    const isSupervisor = hasPermission(req.user!.role, 'order.view_all');
    if (!isSupervisor) {
      return res.json({ shift });
    }

    const totals = calculateShiftTotals(db, shift.id, shift.opening_cash_cents);
    const charges = db
      .prepare(
        `SELECT c.*, u.full_name AS created_by_name
         FROM charges c
         JOIN users u ON u.id = c.created_by
         WHERE c.shift_id = ?
         ORDER BY c.id DESC`,
      )
      .all(shift.id);

    return res.json({ shift, totals, charges });
  });

  // Open a new shift (enforces max_shifts_per_day + locks fond de caisse from passation if present)
  router.post('/open', requirePermission('shift.open'), (req: AuthedRequest, res) => {
    const { openingCashCents, overridePin } = req.body as {
      openingCashCents?: number;
      overridePin?: string;
    };

    const existingOpen = db
      .prepare(`SELECT id FROM shifts WHERE status = 'open' LIMIT 1`)
      .get() as { id: number } | undefined;
    if (existingOpen) {
      return res.status(409).json({ error: 'Un shift est déjà ouvert.' });
    }

    const today = getTodayDate();
    const lastPassation = db
      .prepare(
        `SELECT counted_cash_cents FROM shifts
         WHERE business_date = ? AND status = 'closed' AND close_type = 'passation'
         ORDER BY id DESC LIMIT 1`,
      )
      .get(today) as { counted_cash_cents: number } | undefined;

    const effectiveOpeningCash =
      lastPassation && !hasPermission(req.user!.role, 'shift.close_any')
        ? lastPassation.counted_cash_cents
        : openingCashCents;

    if (
      typeof effectiveOpeningCash !== 'number' ||
      effectiveOpeningCash < 0 ||
      !Number.isInteger(effectiveOpeningCash)
    ) {
      return res.status(400).json({ error: 'Fond de caisse invalide.' });
    }

    const settings = db
      .prepare('SELECT max_shifts_per_day FROM store_settings WHERE id = 1')
      .get() as { max_shifts_per_day: number };

    const todayCount = (
      db
        .prepare('SELECT COUNT(*) AS cnt FROM shifts WHERE business_date = ?')
        .get(today) as { cnt: number }
    ).cnt;

    let approvedBy: number | null = null;
    if (settings.max_shifts_per_day > 0 && todayCount >= settings.max_shifts_per_day) {
      if (hasPermission(req.user!.role, 'shift.close_any')) {
        approvedBy = req.user!.sub;
      } else {
        const sup = verifySupervisorPin(db, overridePin);
        if (!sup) {
          return res.status(403).json({
            error: `Limite quotidienne atteinte (${settings.max_shifts_per_day} shifts/jour). Code PIN Responsable requis.`,
            requiresOverride: true,
          });
        }
        approvedBy = sup.id;
      }
    }

    const shiftNumber = todayCount + 1;
    const result = db
      .prepare(
        `INSERT INTO shifts (business_date, shift_number, status, opened_by, opening_cash_cents, approved_by)
         VALUES (?, ?, 'open', ?, ?, ?)`,
      )
      .run(today, shiftNumber, req.user!.sub, effectiveOpeningCash, approvedBy);

    const shiftId = result.lastInsertRowid as number;
    logAudit(db, {
      userId: req.user!.sub,
      approvedBy,
      action: 'SHIFT_OPEN',
      entityType: 'shift',
      entityId: shiftId,
      details: {
        businessDate: today,
        shiftNumber,
        openingCashCents: effectiveOpeningCash,
        fromPassation: Boolean(lastPassation),
      },
    });

    const shift = db.prepare('SELECT * FROM shifts WHERE id = ?').get(shiftId);
    return res.status(201).json({ shift });
  });

  // Cashier Passation (blind handoff of fond de caisse to next shift — NO Z-report numbers returned!)
  router.post('/:id/passation', requirePermission('shift.close_own'), (req: AuthedRequest, res) => {
    const shiftId = Number(req.params.id);
    const { countedCashCents, closingNote } = req.body as {
      countedCashCents?: number;
      closingNote?: string;
    };

    if (typeof countedCashCents !== 'number' || countedCashCents < 0 || !Number.isInteger(countedCashCents)) {
      return res.status(400).json({ error: 'Fond de caisse transmis invalide.' });
    }

    const shift = db.prepare('SELECT * FROM shifts WHERE id = ?').get(shiftId) as ShiftRow | undefined;
    if (!shift || shift.status !== 'open') {
      return res.status(400).json({ error: 'Shift introuvable ou déjà clôturé.' });
    }

    const totals = calculateShiftTotals(db, shift.id, shift.opening_cash_cents);
    const differenceCents = countedCashCents - totals.expectedCashCents;

    const lastClosed = db
      .prepare(
        `SELECT record_hash FROM shifts WHERE status = 'closed' AND record_hash IS NOT NULL ORDER BY id DESC LIMIT 1`,
      )
      .get() as { record_hash: string } | undefined;

    const prevHash = lastClosed?.record_hash ?? 'GENESIS';
    const closedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const recordHash = computeShiftHash({
      prevHash,
      shiftId: shift.id,
      businessDate: shift.business_date,
      shiftNumber: shift.shift_number,
      expectedCashCents: totals.expectedCashCents,
      countedCashCents,
      closedAt,
      closedBy: req.user!.sub,
    });

    db.prepare(
      `UPDATE shifts
       SET status = 'closed',
           close_type = 'passation',
           closed_by = ?,
           closed_at = ?,
           expected_cash_cents = ?,
           counted_cash_cents = ?,
           difference_cents = ?,
           closing_note = ?,
           prev_hash = ?,
           record_hash = ?
       WHERE id = ? AND status = 'open'`,
    ).run(
      req.user!.sub,
      closedAt,
      totals.expectedCashCents,
      countedCashCents,
      differenceCents,
      closingNote?.trim() || null,
      prevHash,
      recordHash,
      shift.id,
    );

    logAudit(db, {
      userId: req.user!.sub,
      action: 'SHIFT_PASSATION',
      entityType: 'shift',
      entityId: shift.id,
      details: {
        handedOverCashCents: countedCashCents,
        expectedCashCents: totals.expectedCashCents,
        differenceCents,
        recordHash,
      },
    });

    return res.json({
      ok: true,
      shiftNumber: shift.shift_number,
      handedOverCashCents: countedCashCents,
    });
  });

  // X-Report (Manager / Owner ONLY)
  router.get('/:id/x-report', requirePermission('order.view_all'), (req, res) => {
    const shiftId = Number(req.params.id);
    const shift = db
      .prepare(
        `SELECT s.*, u.full_name AS opened_by_name
         FROM shifts s
         JOIN users u ON u.id = s.opened_by
         WHERE s.id = ?`,
      )
      .get(shiftId) as (ShiftRow & { opened_by_name: string }) | undefined;

    if (!shift) {
      return res.status(404).json({ error: 'Shift introuvable.' });
    }

    const totals = calculateShiftTotals(db, shift.id, shift.opening_cash_cents);
    const charges = db
      .prepare(
        `SELECT c.*, u.full_name AS created_by_name
         FROM charges c
         JOIN users u ON u.id = c.created_by
         WHERE c.shift_id = ?
         ORDER BY c.id ASC`,
      )
      .all(shift.id);

    return res.json({ shift, totals, charges });
  });

  // Close day / Z-Report (Admin / Manager ONLY — no mandatory comment)
  router.post('/:id/close', requirePermission('shift.close_any'), async (req: AuthedRequest, res) => {
    const shiftId = Number(req.params.id);
    const { countedCashCents, closingNote } = req.body as {
      countedCashCents?: number;
      closingNote?: string;
    };

    if (typeof countedCashCents !== 'number' || countedCashCents < 0 || !Number.isInteger(countedCashCents)) {
      return res.status(400).json({ error: 'Montant compté invalide.' });
    }

    const shift = db
      .prepare(
        `SELECT s.*, u.full_name AS opened_by_name
         FROM shifts s
         JOIN users u ON u.id = s.opened_by
         WHERE s.id = ?`,
      )
      .get(shiftId) as (ShiftRow & { opened_by_name: string }) | undefined;

    if (!shift || shift.status !== 'open') {
      return res.status(400).json({ error: 'Shift introuvable ou déjà clôturé.' });
    }

    const settings = db
      .prepare('SELECT * FROM store_settings WHERE id = 1')
      .get() as {
      store_name: string;
      currency: string;
      telegram_bot_token: string | null;
      telegram_chat_id: string | null;
    };

    const totals = calculateShiftTotals(db, shift.id, shift.opening_cash_cents);
    const differenceCents = countedCashCents - totals.expectedCashCents;

    const lastClosed = db
      .prepare(
        `SELECT record_hash FROM shifts WHERE status = 'closed' AND record_hash IS NOT NULL ORDER BY id DESC LIMIT 1`,
      )
      .get() as { record_hash: string } | undefined;

    const prevHash = lastClosed?.record_hash ?? 'GENESIS';
    const closedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const recordHash = computeShiftHash({
      prevHash,
      shiftId: shift.id,
      businessDate: shift.business_date,
      shiftNumber: shift.shift_number,
      expectedCashCents: totals.expectedCashCents,
      countedCashCents,
      closedAt,
      closedBy: req.user!.sub,
    });

    db.prepare(
      `UPDATE shifts
       SET status = 'closed',
           close_type = 'cloture',
           closed_by = ?,
           closed_at = ?,
           approved_by = ?,
           expected_cash_cents = ?,
           counted_cash_cents = ?,
           difference_cents = ?,
           closing_note = ?,
           prev_hash = ?,
           record_hash = ?
       WHERE id = ? AND status = 'open'`,
    ).run(
      req.user!.sub,
      closedAt,
      req.user!.sub,
      totals.expectedCashCents,
      countedCashCents,
      differenceCents,
      closingNote?.trim() ?? null,
      prevHash,
      recordHash,
      shift.id,
    );

    logAudit(db, {
      userId: req.user!.sub,
      approvedBy: req.user!.sub,
      action: 'SHIFT_CLOSE',
      entityType: 'shift',
      entityId: shift.id,
      details: {
        expectedCashCents: totals.expectedCashCents,
        countedCashCents,
        differenceCents,
        recordHash,
      },
    });

    const closedShift = db.prepare('SELECT * FROM shifts WHERE id = ?').get(shift.id);

    const telegramResult = await sendTelegramZReport(
      settings.telegram_bot_token,
      settings.telegram_chat_id,
      {
        storeName: settings.store_name,
        currency: settings.currency,
        shiftId: shift.id,
        businessDate: shift.business_date,
        shiftNumber: shift.shift_number,
        openedBy: shift.opened_by_name,
        closedBy: req.user!.fullName,
        openingCashCents: shift.opening_cash_cents,
        cashSalesCents: totals.cashSalesCents,
        cardSalesCents: totals.cardSalesCents,
        refundsCashCents: totals.refundsCashCents,
        cashInCents: totals.cashInCents,
        cashOutCents: totals.cashOutCents,
        expectedCashCents: totals.expectedCashCents,
        countedCashCents,
        differenceCents,
        orderCount: totals.orderCount,
        closingNote: closingNote?.trim() ?? null,
        recordHash,
      },
      { shift: closedShift, totals },
    );

    return res.json({
      shift: closedShift,
      totals,
      telegramBackup: telegramResult,
    });
  });

  // Shift history (Manager / Owner)
  router.get('/', requirePermission('order.view_all'), (req, res) => {
    const limit = Math.min(Number(req.query.limit ?? 30), 100);
    const shifts = db
      .prepare(
        `SELECT s.*,
                uo.full_name AS opened_by_name,
                uc.full_name AS closed_by_name
         FROM shifts s
         JOIN users uo ON uo.id = s.opened_by
         LEFT JOIN users uc ON uc.id = s.closed_by
         ORDER BY s.id DESC
         LIMIT ?`,
      )
      .all(limit);
    return res.json({ shifts });
  });

  return router;
}
