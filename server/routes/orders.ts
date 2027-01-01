import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  requireAuth,
  requirePermission,
  hasPermission,
  verifySupervisorPin,
  type AuthedRequest,
} from '../middleware/auth.js';
import { computeOrderHash } from '../utils/crypto.js';
import { logAudit } from '../utils/audit.js';

interface CreateOrderItemInput {
  productId: number;
  quantity: number;
  note?: string;
}

export function createOrdersRouter(db: DatabaseSync): Router {
  const router = Router();
  router.use(requireAuth(db));

  // Create a sale order atomically with gapless receipt_number + SHA-256 hash chain
  router.post('/', (req: AuthedRequest, res) => {
    const {
      shiftId,
      customerId,
      items,
      discountCents = 0,
      paymentMethod,
      cashPaidCents = 0,
      cardPaidCents = 0,
      note,
      overridePin,
    } = req.body as {
      shiftId?: number;
      customerId?: number | null;
      items?: CreateOrderItemInput[];
      discountCents?: number;
      paymentMethod?: 'cash' | 'card' | 'mixed';
      cashPaidCents?: number;
      cardPaidCents?: number;
      note?: string;
      overridePin?: string;
    };

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Le panier est vide.' });
    }
    if (paymentMethod !== 'cash' && paymentMethod !== 'card' && paymentMethod !== 'mixed') {
      return res.status(400).json({ error: 'Mode de paiement invalide.' });
    }
    if (typeof discountCents !== 'number' || discountCents < 0 || !Number.isInteger(discountCents)) {
      return res.status(400).json({ error: 'Remise invalide.' });
    }

    const activeShift = (
      shiftId
        ? db.prepare(`SELECT * FROM shifts WHERE id = ? AND status = 'open'`).get(shiftId)
        : db.prepare(`SELECT * FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`).get()
    ) as { id: number } | undefined;

    if (!activeShift) {
      return res.status(400).json({ error: 'Aucun shift ouvert. Veuillez ouvrir la caisse.' });
    }

    const resolvedItems: Array<{
      productId: number;
      name: string;
      unitPriceCents: number;
      quantity: number;
      lineTotalCents: number;
      note: string | null;
    }> = [];

    let subtotalCents = 0;
    const getProduct = db.prepare(
      'SELECT id, name, price_cents, is_active, deleted_at FROM products WHERE id = ?',
    );

    for (const item of items) {
      if (!item.productId || !Number.isInteger(item.quantity) || item.quantity <= 0) {
        return res.status(400).json({ error: 'Quantité article invalide.' });
      }
      const prod = getProduct.get(item.productId) as
        | { id: number; name: string; price_cents: number; is_active: number; deleted_at: string | null }
        | undefined;
      if (!prod || prod.deleted_at || prod.is_active !== 1) {
        return res.status(400).json({ error: `Produit introuvable ou archivé (ID ${item.productId}).` });
      }
      const lineTotalCents = prod.price_cents * item.quantity;
      subtotalCents += lineTotalCents;
      resolvedItems.push({
        productId: prod.id,
        name: prod.name,
        unitPriceCents: prod.price_cents,
        quantity: item.quantity,
        lineTotalCents,
        note: item.note?.trim() || null,
      });
    }

    if (discountCents > subtotalCents) {
      return res.status(400).json({ error: 'La remise ne peut pas dépasser le sous-total.' });
    }

    const settings = db
      .prepare('SELECT max_cashier_discount_pct FROM store_settings WHERE id = 1')
      .get() as { max_cashier_discount_pct: number };

    let approvedBy: number | null = null;
    if (discountCents > 0 && !hasPermission(req.user!.role, 'order.discount')) {
      const pct = subtotalCents > 0 ? (discountCents / subtotalCents) * 100 : 0;
      if (pct > settings.max_cashier_discount_pct) {
        const sup = verifySupervisorPin(db, overridePin);
        if (!sup) {
          return res.status(403).json({
            error: 'Remise supérieure au plafond caissier. Code PIN Responsable requis.',
            requiresOverride: true,
          });
        }
        approvedBy = sup.id;
      }
    }

    const totalCents = subtotalCents - discountCents;
    const totalPaid = cashPaidCents + cardPaidCents;
    if (totalPaid < totalCents) {
      return res.status(400).json({ error: 'Montant encaissé insuffisant.' });
    }

    const changeCents =
      paymentMethod === 'card' ? 0 : Math.max(0, cashPaidCents + cardPaidCents - totalCents);

    const createdAt = new Date().toISOString().replace('T', ' ').slice(0, 19);

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE receipt_counter SET last_number = last_number + 1 WHERE id = 1').run();
      const { last_number: receiptNumber } = db
        .prepare('SELECT last_number FROM receipt_counter WHERE id = 1')
        .get() as { last_number: number };

      const lastOrder = db
        .prepare('SELECT record_hash FROM orders ORDER BY id DESC LIMIT 1')
        .get() as { record_hash: string } | undefined;
      const prevHash = lastOrder?.record_hash ?? 'GENESIS';

      const recordHash = computeOrderHash({
        prevHash,
        receiptNumber,
        orderType: 'sale',
        totalCents,
        createdAt,
        cashierId: req.user!.sub,
      });

      const orderRes = db
        .prepare(
          `INSERT INTO orders (
            receipt_number, order_type, shift_id, cashier_id, customer_id, approved_by,
            subtotal_cents, discount_cents, total_cents,
            cash_paid_cents, card_paid_cents, change_cents,
            payment_method, note, created_at, prev_hash, record_hash
          ) VALUES (?, 'sale', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          receiptNumber,
          activeShift.id,
          req.user!.sub,
          customerId ?? null,
          approvedBy,
          subtotalCents,
          discountCents,
          totalCents,
          cashPaidCents,
          cardPaidCents,
          changeCents,
          paymentMethod,
          note?.trim() || null,
          createdAt,
          prevHash,
          recordHash,
        );

      const orderId = orderRes.lastInsertRowid as number;
      const insertItem = db.prepare(
        `INSERT INTO order_items (
          order_id, product_id, product_name_snapshot, unit_price_cents, quantity, line_total_cents, note
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const item of resolvedItems) {
        insertItem.run(
          orderId,
          item.productId,
          item.name,
          item.unitPriceCents,
          item.quantity,
          item.lineTotalCents,
          item.note,
        );
      }

      if (approvedBy) {
        logAudit(db, {
          userId: req.user!.sub,
          approvedBy,
          action: 'ORDER_DISCOUNT_OVERRIDE',
          entityType: 'order',
          entityId: orderId,
          details: { receiptNumber, discountCents, subtotalCents },
        });
      }

      db.exec('COMMIT');

      const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
      const orderItems = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId);
      return res.status(201).json({ order, items: orderItems });
    } catch (err) {
      db.exec('ROLLBACK');
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Erreur lors de la création du ticket.',
      });
    }
  });

  // Refund / Void an existing paid order (append-only negative order)
  router.post('/:id/refund', (req: AuthedRequest, res) => {
    const orderId = Number(req.params.id);
    const { reason, overridePin } = req.body as { reason?: string; overridePin?: string };

    if (!reason || reason.trim().length < 3) {
      return res.status(400).json({ error: 'Motif de remboursement obligatoire.' });
    }

    let approvedBy: number | null = null;
    if (hasPermission(req.user!.role, 'order.refund')) {
      approvedBy = req.user!.sub;
    } else {
      const sup = verifySupervisorPin(db, overridePin);
      if (!sup) {
        return res.status(403).json({
          error: 'Remboursement refusé. Code PIN Responsable requis.',
          requiresOverride: true,
        });
      }
      approvedBy = sup.id;
    }

    const original = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as
      | {
          id: number;
          receipt_number: number;
          order_type: string;
          shift_id: number;
          customer_id: number | null;
          subtotal_cents: number;
          discount_cents: number;
          total_cents: number;
          cash_paid_cents: number;
          card_paid_cents: number;
          change_cents: number;
          payment_method: 'cash' | 'card' | 'mixed';
        }
      | undefined;

    if (!original) {
      return res.status(404).json({ error: 'Ticket introuvable.' });
    }
    if (original.order_type === 'refund') {
      return res.status(400).json({ error: 'Impossible de rembourser un ticket déjà remboursé.' });
    }

    const alreadyRefunded = db
      .prepare(`SELECT id FROM orders WHERE parent_order_id = ? AND order_type = 'refund'`)
      .get(orderId);
    if (alreadyRefunded) {
      return res.status(409).json({ error: 'Ce ticket a déjà été remboursé.' });
    }

    const openShift = db
      .prepare(`SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`)
      .get() as { id: number } | undefined;
    if (!openShift) {
      return res.status(400).json({ error: 'Aucun shift ouvert pour enregistrer le remboursement.' });
    }

    const origItems = db
      .prepare('SELECT * FROM order_items WHERE order_id = ?')
      .all(orderId) as Array<{
      product_id: number | null;
      product_name_snapshot: string;
      unit_price_cents: number;
      quantity: number;
      line_total_cents: number;
      note: string | null;
    }>;

    const netCash = original.cash_paid_cents - original.change_cents;
    const totalCents = -original.total_cents;
    const createdAt = new Date().toISOString().replace('T', ' ').slice(0, 19);

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE receipt_counter SET last_number = last_number + 1 WHERE id = 1').run();
      const { last_number: receiptNumber } = db
        .prepare('SELECT last_number FROM receipt_counter WHERE id = 1')
        .get() as { last_number: number };

      const lastOrder = db
        .prepare('SELECT record_hash FROM orders ORDER BY id DESC LIMIT 1')
        .get() as { record_hash: string } | undefined;
      const prevHash = lastOrder?.record_hash ?? 'GENESIS';

      const recordHash = computeOrderHash({
        prevHash,
        receiptNumber,
        orderType: 'refund',
        totalCents,
        createdAt,
        cashierId: req.user!.sub,
      });

      const refundRes = db
        .prepare(
          `INSERT INTO orders (
            receipt_number, order_type, parent_order_id, shift_id, cashier_id, customer_id, approved_by,
            subtotal_cents, discount_cents, total_cents,
            cash_paid_cents, card_paid_cents, change_cents,
            payment_method, note, created_at, prev_hash, record_hash
          ) VALUES (?, 'refund', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
        )
        .run(
          receiptNumber,
          original.id,
          openShift.id,
          req.user!.sub,
          original.customer_id,
          approvedBy,
          -original.subtotal_cents,
          -original.discount_cents,
          totalCents,
          -netCash,
          -original.card_paid_cents,
          original.payment_method,
          `Remboursement #${original.receipt_number}: ${reason.trim()}`,
          createdAt,
          prevHash,
          recordHash,
        );

      const refundId = refundRes.lastInsertRowid as number;
      const insertItem = db.prepare(
        `INSERT INTO order_items (
          order_id, product_id, product_name_snapshot, unit_price_cents, quantity, line_total_cents, note
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const item of origItems) {
        insertItem.run(
          refundId,
          item.product_id,
          item.product_name_snapshot,
          -item.unit_price_cents,
          item.quantity,
          -item.line_total_cents,
          item.note,
        );
      }

      logAudit(db, {
        userId: req.user!.sub,
        approvedBy,
        action: 'ORDER_REFUND',
        entityType: 'order',
        entityId: refundId,
        details: {
          originalOrderId: original.id,
          originalReceiptNumber: original.receipt_number,
          refundReceiptNumber: receiptNumber,
          reason: reason.trim(),
          totalCents,
        },
      });

      db.exec('COMMIT');
      const refundOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(refundId);
      return res.status(201).json({ order: refundOrder });
    } catch (err) {
      db.exec('ROLLBACK');
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Erreur lors du remboursement.',
      });
    }
  });

  // Increment reprint count & log audit event
  router.post('/:id/reprint', (req: AuthedRequest, res) => {
    const orderId = Number(req.params.id);
    const existing = db
      .prepare('SELECT id, receipt_number, reprint_count FROM orders WHERE id = ?')
      .get(orderId) as { id: number; receipt_number: number; reprint_count: number } | undefined;

    if (!existing) {
      return res.status(404).json({ error: 'Ticket introuvable.' });
    }

    db.prepare('UPDATE orders SET reprint_count = reprint_count + 1 WHERE id = ?').run(orderId);
    const newCount = existing.reprint_count + 1;

    logAudit(db, {
      userId: req.user!.sub,
      action: 'ORDER_REPRINT',
      entityType: 'order',
      entityId: orderId,
      details: { receiptNumber: existing.receipt_number, reprintCount: newCount },
    });

    return res.json({ reprintCount: newCount });
  });

  // Report an error / cancel a ticket by receipt_number (used by Cashier without exposing full order history)
  router.post('/report-error', (req: AuthedRequest, res) => {
    const { receiptNumber, errorType, details, overridePin } = req.body as {
      receiptNumber?: number;
      errorType?: string;
      details?: string;
      overridePin?: string;
    };

    if (!receiptNumber || !Number.isInteger(receiptNumber) || receiptNumber <= 0) {
      return res.status(400).json({ error: 'Numéro de ticket invalide.' });
    }
    if (!errorType || errorType.trim().length < 2) {
      return res.status(400).json({ error: 'Veuillez sélectionner le type d’erreur.' });
    }

    const original = db
      .prepare('SELECT * FROM orders WHERE receipt_number = ?')
      .get(receiptNumber) as
      | {
          id: number;
          receipt_number: number;
          order_type: string;
          shift_id: number;
          customer_id: number | null;
          subtotal_cents: number;
          discount_cents: number;
          total_cents: number;
          cash_paid_cents: number;
          card_paid_cents: number;
          change_cents: number;
          payment_method: 'cash' | 'card' | 'mixed';
        }
      | undefined;

    if (!original) {
      return res.status(404).json({ error: `Ticket #${receiptNumber} introuvable.` });
    }
    if (original.order_type === 'refund') {
      return res.status(400).json({ error: 'Ce ticket est déjà un avoir / remboursement.' });
    }

    const openShift = db
      .prepare(`SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`)
      .get() as { id: number } | undefined;
    if (!openShift) {
      return res.status(400).json({ error: 'Aucun shift ouvert.' });
    }
    if (!hasPermission(req.user!.role, 'order.view_all') && original.shift_id !== openShift.id) {
      return res.status(403).json({ error: 'Ce ticket n’appartient pas au shift en cours.' });
    }

    const alreadyRefunded = db
      .prepare(`SELECT id FROM orders WHERE parent_order_id = ? AND order_type = 'refund'`)
      .get(original.id);
    if (alreadyRefunded) {
      return res.status(409).json({ error: `Le ticket #${receiptNumber} a déjà été annulé / remboursé.` });
    }

    let approvedBy: number | null = null;
    if (hasPermission(req.user!.role, 'order.refund')) {
      approvedBy = req.user!.sub;
    } else {
      const sup = verifySupervisorPin(db, overridePin);
      if (!sup) {
        return res.status(403).json({
          error: 'Annulation / correction refusée. Code PIN Responsable requis.',
          requiresOverride: true,
        });
      }
      approvedBy = sup.id;
    }

    const origItems = db
      .prepare('SELECT * FROM order_items WHERE order_id = ?')
      .all(original.id) as Array<{
      product_id: number | null;
      product_name_snapshot: string;
      unit_price_cents: number;
      quantity: number;
      line_total_cents: number;
      note: string | null;
    }>;

    const netCash = original.cash_paid_cents - original.change_cents;
    const totalCents = -original.total_cents;
    const createdAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const reasonLabel = details?.trim() ? `${errorType.trim()} — ${details.trim()}` : errorType.trim();

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE receipt_counter SET last_number = last_number + 1 WHERE id = 1').run();
      const { last_number: newReceiptNumber } = db
        .prepare('SELECT last_number FROM receipt_counter WHERE id = 1')
        .get() as { last_number: number };

      const lastOrder = db
        .prepare('SELECT record_hash FROM orders ORDER BY id DESC LIMIT 1')
        .get() as { record_hash: string } | undefined;
      const prevHash = lastOrder?.record_hash ?? 'GENESIS';

      const recordHash = computeOrderHash({
        prevHash,
        receiptNumber: newReceiptNumber,
        orderType: 'refund',
        totalCents,
        createdAt,
        cashierId: req.user!.sub,
      });

      const refundRes = db
        .prepare(
          `INSERT INTO orders (
            receipt_number, order_type, parent_order_id, shift_id, cashier_id, customer_id, approved_by,
            subtotal_cents, discount_cents, total_cents,
            cash_paid_cents, card_paid_cents, change_cents,
            payment_method, note, created_at, prev_hash, record_hash
          ) VALUES (?, 'refund', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
        )
        .run(
          newReceiptNumber,
          original.id,
          openShift.id,
          req.user!.sub,
          original.customer_id,
          approvedBy,
          -original.subtotal_cents,
          -original.discount_cents,
          totalCents,
          -netCash,
          -original.card_paid_cents,
          original.payment_method,
          `Erreur #${original.receipt_number}: ${reasonLabel}`,
          createdAt,
          prevHash,
          recordHash,
        );

      const refundId = refundRes.lastInsertRowid as number;
      const insertItem = db.prepare(
        `INSERT INTO order_items (
          order_id, product_id, product_name_snapshot, unit_price_cents, quantity, line_total_cents, note
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const item of origItems) {
        insertItem.run(
          refundId,
          item.product_id,
          item.product_name_snapshot,
          -item.unit_price_cents,
          item.quantity,
          -item.line_total_cents,
          item.note,
        );
      }

      logAudit(db, {
        userId: req.user!.sub,
        approvedBy,
        action: 'ORDER_ERROR_REPORT',
        entityType: 'order',
        entityId: refundId,
        details: {
          originalReceiptNumber: original.receipt_number,
          refundReceiptNumber: newReceiptNumber,
          errorType: errorType.trim(),
          details: details?.trim() || null,
          totalCents,
        },
      });

      db.exec('COMMIT');
      const refundOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(refundId);
      return res.status(201).json({ order: refundOrder });
    } catch (err) {
      db.exec('ROLLBACK');
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Erreur lors du signalement.',
      });
    }
  });

  // List orders (Manager / Owner only — cashiers have no access to history)
  router.get('/', requirePermission('order.view_all'), (req: AuthedRequest, res) => {
    const { shiftId, receiptNumber, paymentMethod, date, limit = '50' } = req.query as Record<
      string,
      string | undefined
    >;

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (shiftId) {
      conditions.push('o.shift_id = ?');
      params.push(Number(shiftId));
    }
    if (date) {
      conditions.push('substr(o.created_at, 1, 10) = ?');
      params.push(date);
    }

    if (receiptNumber) {
      conditions.push('o.receipt_number = ?');
      params.push(Number(receiptNumber));
    }
    if (paymentMethod) {
      conditions.push('o.payment_method = ?');
      params.push(paymentMethod);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const maxRows = Math.min(Number(limit) || 50, 200);

    const orders = db
      .prepare(
        `SELECT o.*,
                u.full_name AS cashier_name,
                c.full_name AS customer_name,
                EXISTS(SELECT 1 FROM orders r WHERE r.parent_order_id = o.id AND r.order_type = 'refund') AS is_refunded
         FROM orders o
         JOIN users u ON u.id = o.cashier_id
         LEFT JOIN customers c ON c.id = o.customer_id
         ${where}
         ORDER BY o.id DESC
         LIMIT ?`,
      )
      .all(...params, maxRows);

    return res.json({ orders });
  });

  // Get single order with line items
  router.get('/:id', (req: AuthedRequest, res) => {
    const orderId = Number(req.params.id);
    const order = db
      .prepare(
        `SELECT o.*, u.full_name AS cashier_name, c.full_name AS customer_name
         FROM orders o
         JOIN users u ON u.id = o.cashier_id
         LEFT JOIN customers c ON c.id = o.customer_id
         WHERE o.id = ?`,
      )
      .get(orderId) as { shift_id: number } | undefined;

    if (!order) {
      return res.status(404).json({ error: 'Ticket introuvable.' });
    }

    if (!hasPermission(req.user!.role, 'order.view_all')) {
      const openShift = db
        .prepare(`SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`)
        .get() as { id: number } | undefined;
      if (!openShift || order.shift_id !== openShift.id) {
        return res.status(403).json({ error: 'Accès limité au shift en cours.' });
      }
    }

    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId);
    return res.json({ order, items });
  });

  return router;
}
