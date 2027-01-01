import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { requireAuth, requirePermission, type AuthedRequest } from '../middleware/auth.js';
import { computeOrderHash, computeShiftHash } from '../utils/crypto.js';
import { calculateShiftTotals } from './shifts.js';
import { logAudit } from '../utils/audit.js';
import { sendTelegramZReport } from '../utils/telegram.js';

export function verifyHashChainIntegrity(db: DatabaseSync) {
  const orders = db
    .prepare(
      `SELECT id, receipt_number, order_type, total_cents, created_at, cashier_id, prev_hash, record_hash
       FROM orders ORDER BY id ASC`,
    )
    .all() as Array<{
    id: number;
    receipt_number: number;
    order_type: string;
    total_cents: number;
    created_at: string;
    cashier_id: number;
    prev_hash: string;
    record_hash: string;
  }>;

  let expectedPrevOrderHash = 'GENESIS';
  let expectedReceipt = 1;
  for (const o of orders) {
    if (o.receipt_number !== expectedReceipt) {
      return {
        valid: false,
        checkedOrders: orders.length,
        checkedShifts: 0,
        brokenAt: {
          type: 'order_gap',
          id: o.id,
          receiptNumber: o.receipt_number,
          expectedReceipt,
        },
      };
    }
    const recomputed = computeOrderHash({
      prevHash: expectedPrevOrderHash,
      receiptNumber: o.receipt_number,
      orderType: o.order_type,
      totalCents: o.total_cents,
      createdAt: o.created_at,
      cashierId: o.cashier_id,
    });
    if (o.prev_hash !== expectedPrevOrderHash || o.record_hash !== recomputed) {
      return {
        valid: false,
        checkedOrders: orders.length,
        checkedShifts: 0,
        brokenAt: {
          type: 'order_hash',
          id: o.id,
          receiptNumber: o.receipt_number,
        },
      };
    }
    expectedPrevOrderHash = o.record_hash;
    expectedReceipt += 1;
  }

  const shifts = db
    .prepare(
      `SELECT id, business_date, shift_number, expected_cash_cents, counted_cash_cents, closed_at, closed_by, prev_hash, record_hash
       FROM shifts
       WHERE status = 'closed'
       ORDER BY id ASC`,
    )
    .all() as Array<{
    id: number;
    business_date: string;
    shift_number: number;
    expected_cash_cents: number;
    counted_cash_cents: number;
    closed_at: string;
    closed_by: number;
    prev_hash: string;
    record_hash: string;
  }>;

  let expectedPrevShiftHash = 'GENESIS';
  for (const s of shifts) {
    const recomputed = computeShiftHash({
      prevHash: expectedPrevShiftHash,
      shiftId: s.id,
      businessDate: s.business_date,
      shiftNumber: s.shift_number,
      expectedCashCents: s.expected_cash_cents,
      countedCashCents: s.counted_cash_cents,
      closedAt: s.closed_at,
      closedBy: s.closed_by,
    });
    if (s.prev_hash !== expectedPrevShiftHash || s.record_hash !== recomputed) {
      return {
        valid: false,
        checkedOrders: orders.length,
        checkedShifts: shifts.length,
        brokenAt: {
          type: 'shift_hash',
          id: s.id,
          businessDate: s.business_date,
        },
      };
    }
    expectedPrevShiftHash = s.record_hash;
  }

  return {
    valid: true,
    checkedOrders: orders.length,
    checkedShifts: shifts.length,
    brokenAt: null,
  };
}

export function createGovernanceRouter(db: DatabaseSync): Router {
  const router = Router();

  // Public store branding (name, currency, locale) for login screen
  router.get('/settings/public', (_req, res) => {
    const s = db
      .prepare(
        `SELECT store_name, currency, locale, max_shifts_per_day, blind_closing, max_cash_diff_cents, max_cashier_discount_pct, direct_checkout, cashier_can_add_charges, receipt_footer
         FROM store_settings WHERE id = 1`,
      )
      .get();
    return res.json({ settings: s });
  });

  router.use(requireAuth(db));

  router.get('/settings', (_req, res) => {
    const settings = db.prepare('SELECT * FROM store_settings WHERE id = 1').get();
    return res.json({ settings });
  });

  router.put('/settings', requirePermission('store.configure'), (req: AuthedRequest, res) => {
    const {
      storeName,
      currency,
      locale,
      maxShiftsPerDay,
      blindClosing,
      maxCashDiffCents,
      maxCashierDiscountPct,
      directCheckout,
      cashierCanAddCharges,
      receiptFooter,
      telegramBotToken,
      telegramChatId,
    } = req.body as Record<string, unknown>;

    db.prepare(
      `UPDATE store_settings
       SET store_name = COALESCE(?, store_name),
           currency = COALESCE(?, currency),
           locale = COALESCE(?, locale),
           max_shifts_per_day = COALESCE(?, max_shifts_per_day),
           blind_closing = COALESCE(?, blind_closing),
           max_cash_diff_cents = COALESCE(?, max_cash_diff_cents),
           max_cashier_discount_pct = COALESCE(?, max_cashier_discount_pct),
           direct_checkout = COALESCE(?, direct_checkout),
           cashier_can_add_charges = COALESCE(?, cashier_can_add_charges),
           receipt_footer = COALESCE(?, receipt_footer),
           telegram_bot_token = COALESCE(?, telegram_bot_token),
           telegram_chat_id = COALESCE(?, telegram_chat_id),
           updated_at = datetime('now')
       WHERE id = 1`,
    ).run(
      (storeName as string) ?? null,
      (currency as string) ?? null,
      (locale as string) ?? null,
      (maxShiftsPerDay as number) ?? null,
      (blindClosing as number) ?? null,
      (maxCashDiffCents as number) ?? null,
      (maxCashierDiscountPct as number) ?? null,
      (directCheckout as number) ?? null,
      (cashierCanAddCharges as number) ?? null,
      (receiptFooter as string) ?? null,
      (telegramBotToken as string) ?? null,
      (telegramChatId as string) ?? null,
    );

    logAudit(db, {
      userId: req.user!.sub,
      action: 'SETTINGS_UPDATE',
      entityType: 'store_settings',
      entityId: 1,
    });

    const settings = db.prepare('SELECT * FROM store_settings WHERE id = 1').get();
    return res.json({ settings });
  });

  router.get('/dashboard/summary', requirePermission('remote.access'), (_req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const todayStats = db
      .prepare(
        `SELECT
          COUNT(CASE WHEN order_type = 'sale' THEN 1 END) AS sale_count,
          COUNT(CASE WHEN order_type = 'refund' THEN 1 END) AS refund_count,
          COALESCE(SUM(CASE WHEN order_type = 'sale' THEN total_cents ELSE 0 END), 0) AS gross_sales_cents,
          COALESCE(SUM(total_cents), 0) AS net_sales_cents,
          COALESCE(SUM(cash_paid_cents - change_cents), 0) AS cash_total_cents,
          COALESCE(SUM(card_paid_cents), 0) AS card_total_cents
         FROM orders
         WHERE substr(created_at, 1, 10) = ?`,
      )
      .get(today) as Record<string, number>;

    const activeShift = db
      .prepare(
        `SELECT s.*, u.full_name AS opened_by_name
         FROM shifts s
         JOIN users u ON u.id = s.opened_by
         WHERE s.status = 'open'
         ORDER BY s.id DESC
         LIMIT 1`,
      )
      .get() as { id: number; opening_cash_cents: number; opened_by_name: string } | undefined;

    const activeTotals = activeShift
      ? calculateShiftTotals(db, activeShift.id, activeShift.opening_cash_cents)
      : null;

    const integrity = verifyHashChainIntegrity(db);

    return res.json({
      date: today,
      todayStats,
      activeShift: activeShift ? { ...activeShift, totals: activeTotals } : null,
      integrity,
    });
  });

  router.get('/audit-logs', requirePermission('audit.view'), (req, res) => {
    const limit = Math.min(Number(req.query.limit ?? 100), 300);
    const logs = db
      .prepare(
        `SELECT a.*,
                u.full_name AS user_name,
                ap.full_name AS approved_by_name
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.user_id
         LEFT JOIN users ap ON ap.id = a.approved_by
         ORDER BY a.id DESC
         LIMIT ?`,
      )
      .all(limit);
    return res.json({ logs });
  });

  router.get('/integrity/verify', (_req, res) => {
    const result = verifyHashChainIntegrity(db);
    return res.json(result);
  });

  router.post('/backup/now', requirePermission('backup.trigger'), async (req: AuthedRequest, res) => {
    const settings = db.prepare('SELECT * FROM store_settings WHERE id = 1').get() as {
      store_name: string;
      currency: string;
      telegram_bot_token: string | null;
      telegram_chat_id: string | null;
    };

    const today = new Date().toISOString().slice(0, 10);
    const recentOrders = db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 100').all();
    const recentShifts = db.prepare('SELECT * FROM shifts ORDER BY id DESC LIMIT 30').all();

    const tgResult = await sendTelegramZReport(
      settings.telegram_bot_token,
      settings.telegram_chat_id,
      {
        storeName: settings.store_name,
        currency: settings.currency,
        shiftId: 0,
        businessDate: today,
        shiftNumber: 0,
        openedBy: req.user!.fullName,
        closedBy: req.user!.fullName,
        openingCashCents: 0,
        cashSalesCents: 0,
        cardSalesCents: 0,
        refundsCashCents: 0,
        cashInCents: 0,
        cashOutCents: 0,
        expectedCashCents: 0,
        countedCashCents: 0,
        differenceCents: 0,
        orderCount: recentOrders.length,
        closingNote: 'Sauvegarde manuelle déclenchée par le responsable',
        recordHash: 'MANUAL_BACKUP',
      },
      { exportedAt: new Date().toISOString(), recentShifts, recentOrders },
    );

    logAudit(db, {
      userId: req.user!.sub,
      action: 'BACKUP_TRIGGER',
      entityType: 'system',
      details: tgResult,
    });

    return res.json({ ok: true, telegram: tgResult });
  });

  return router;
}
