import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { requireAuth, requirePermission, hasPermission, type AuthedRequest } from '../middleware/auth.js';
import { logAudit } from '../utils/audit.js';

export function createChargesRouter(db: DatabaseSync): Router {
  const router = Router();
  router.use(requireAuth(db));

  // List active charge types (Gaz, Électricité, etc.)
  router.get('/types', (_req, res) => {
    const types = db
      .prepare('SELECT * FROM charge_types WHERE is_active = 1 ORDER BY id ASC')
      .all();
    return res.json({ types });
  });

  // Add a new charge type (Admin / Manager only)
  router.post('/types', requirePermission('store.configure'), (req: AuthedRequest, res) => {
    const { name } = req.body as { name?: string };
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Nom de charge requis.' });
    }
    try {
      const info = db
        .prepare('INSERT INTO charge_types (name, is_active) VALUES (?, 1)')
        .run(name.trim());
      logAudit(db, {
        userId: req.user!.sub,
        action: 'CHARGE_TYPE_CREATE',
        entityType: 'charge_type',
        entityId: info.lastInsertRowid as number,
        details: { name: name.trim() },
      });
      const type = db.prepare('SELECT * FROM charge_types WHERE id = ?').get(info.lastInsertRowid);
      return res.status(201).json({ type });
    } catch {
      return res.status(409).json({ error: 'Ce type de charge existe déjà.' });
    }
  });

  // List recent charges (Manager / Owner only)
  router.get('/', requirePermission('order.view_all'), (req, res) => {
    const limit = Math.min(Number(req.query.limit ?? 50), 200);
    const charges = db
      .prepare(
        `SELECT c.*, u.full_name AS created_by_name
         FROM charges c
         JOIN users u ON u.id = c.created_by
         ORDER BY c.id DESC
         LIMIT ?`,
      )
      .all(limit);
    return res.json({ charges });
  });

  // Record a charge (Admin/Manager always allowed; Cashier allowed only if cashier_can_add_charges = 1)
  router.post('/', (req: AuthedRequest, res) => {
    const settings = db
      .prepare('SELECT cashier_can_add_charges FROM store_settings WHERE id = 1')
      .get() as { cashier_can_add_charges: number };

    const isSupervisor = hasPermission(req.user!.role, 'order.view_all');
    if (!isSupervisor && settings.cashier_can_add_charges !== 1) {
      return res.status(403).json({
        error: 'Saisie des charges désactivée pour les caissiers par l’administrateur.',
      });
    }

    const { chargeTypeId, amountCents, note } = req.body as {
      chargeTypeId?: number;
      amountCents?: number;
      note?: string;
    };

    if (!chargeTypeId || !Number.isInteger(chargeTypeId)) {
      return res.status(400).json({ error: 'Type de charge requis.' });
    }
    if (typeof amountCents !== 'number' || amountCents <= 0 || !Number.isInteger(amountCents)) {
      return res.status(400).json({ error: 'Montant invalide.' });
    }

    const chargeType = db
      .prepare('SELECT id, name FROM charge_types WHERE id = ? AND is_active = 1')
      .get(chargeTypeId) as { id: number; name: string } | undefined;
    if (!chargeType) {
      return res.status(404).json({ error: 'Type de charge introuvable.' });
    }

    const openShift = db
      .prepare(`SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`)
      .get() as { id: number } | undefined;

    if (!openShift && !isSupervisor) {
      return res.status(400).json({ error: 'Aucun shift ouvert.' });
    }

    const info = db
      .prepare(
        `INSERT INTO charges (shift_id, charge_type_id, charge_name_snapshot, amount_cents, note, created_by)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        openShift?.id ?? null,
        chargeType.id,
        chargeType.name,
        amountCents,
        note?.trim() || null,
        req.user!.sub,
      );

    logAudit(db, {
      userId: req.user!.sub,
      action: 'CHARGE_CREATE',
      entityType: 'charge',
      entityId: info.lastInsertRowid as number,
      details: {
        shiftId: openShift?.id ?? null,
        chargeType: chargeType.name,
        amountCents,
        note: note?.trim() || null,
      },
    });

    const charge = db.prepare('SELECT * FROM charges WHERE id = ?').get(info.lastInsertRowid);
    return res.status(201).json({ charge });
  });

  return router;
}
