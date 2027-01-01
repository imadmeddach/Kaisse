import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { requireAuth, requirePermission, type AuthedRequest } from '../middleware/auth.js';
import { logAudit } from '../utils/audit.js';

export function createCustomersRouter(db: DatabaseSync): Router {
  const router = Router();
  router.use(requireAuth(db));

  router.get('/', (req, res) => {
    const q = (req.query.q as string | undefined)?.trim();
    const customers = q
      ? db
          .prepare(
            `SELECT * FROM customers
             WHERE deleted_at IS NULL AND (full_name LIKE ? OR phone LIKE ?)
             ORDER BY full_name ASC`,
          )
          .all(`%${q}%`, `%${q}%`)
      : db
          .prepare('SELECT * FROM customers WHERE deleted_at IS NULL ORDER BY full_name ASC')
          .all();
    return res.json({ customers });
  });

  router.post('/', requirePermission('customer.write'), (req: AuthedRequest, res) => {
    const { fullName, phone, email, notes } = req.body as {
      fullName?: string;
      phone?: string;
      email?: string;
      notes?: string;
    };
    if (!fullName || !fullName.trim()) {
      return res.status(400).json({ error: 'Nom du client requis.' });
    }
    const info = db
      .prepare(
        `INSERT INTO customers (full_name, phone, email, notes, created_by)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(fullName.trim(), phone?.trim() || null, email?.trim() || null, notes?.trim() || null, req.user!.sub);

    logAudit(db, {
      userId: req.user!.sub,
      action: 'CUSTOMER_CREATE',
      entityType: 'customer',
      entityId: info.lastInsertRowid as number,
      details: { fullName: fullName.trim() },
    });

    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(info.lastInsertRowid);
    return res.status(201).json({ customer });
  });

  router.put('/:id', requirePermission('customer.write'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { fullName, phone, email, notes } = req.body as {
      fullName?: string;
      phone?: string;
      email?: string;
      notes?: string;
    };
    db.prepare(
      `UPDATE customers
       SET full_name = COALESCE(?, full_name),
           phone = COALESCE(?, phone),
           email = COALESCE(?, email),
           notes = COALESCE(?, notes)
       WHERE id = ? AND deleted_at IS NULL`,
    ).run(fullName?.trim() ?? null, phone ?? null, email ?? null, notes ?? null, id);

    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    return res.json({ customer });
  });

  router.delete('/:id', requirePermission('customer.delete'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    db.prepare(
      `UPDATE customers SET deleted_at = datetime('now'), deleted_by = ? WHERE id = ? AND deleted_at IS NULL`,
    ).run(req.user!.sub, id);

    logAudit(db, {
      userId: req.user!.sub,
      action: 'CUSTOMER_SOFT_DELETE',
      entityType: 'customer',
      entityId: id,
    });
    return res.json({ deleted: true });
  });

  return router;
}
