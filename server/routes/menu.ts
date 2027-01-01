import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { requireAuth, requirePermission, type AuthedRequest } from '../middleware/auth.js';
import { logAudit } from '../utils/audit.js';

export function createMenuRouter(db: DatabaseSync): Router {
  const router = Router();
  router.use(requireAuth(db));

  // Categories
  router.get('/categories', (_req, res) => {
    const categories = db
      .prepare(
        `SELECT * FROM categories
         WHERE deleted_at IS NULL
         ORDER BY sort_order ASC, id ASC`,
      )
      .all();
    return res.json({ categories });
  });

  router.post('/categories', requirePermission('menu.manage'), (req: AuthedRequest, res) => {
    const { name, color = '#2563EB', sortOrder = 0 } = req.body as {
      name?: string;
      color?: string;
      sortOrder?: number;
    };
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Nom de catégorie requis.' });
    }
    const info = db
      .prepare('INSERT INTO categories (name, color, sort_order) VALUES (?, ?, ?)')
      .run(name.trim(), color, sortOrder);
    logAudit(db, {
      userId: req.user!.sub,
      action: 'CATEGORY_CREATE',
      entityType: 'category',
      entityId: info.lastInsertRowid as number,
      details: { name: name.trim() },
    });
    const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(info.lastInsertRowid);
    return res.status(201).json({ category });
  });

  router.put('/categories/:id', requirePermission('menu.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { name, color, sortOrder, isActive } = req.body as {
      name?: string;
      color?: string;
      sortOrder?: number;
      isActive?: number;
    };
    db.prepare(
      `UPDATE categories
       SET name = COALESCE(?, name),
           color = COALESCE(?, color),
           sort_order = COALESCE(?, sort_order),
           is_active = COALESCE(?, is_active)
       WHERE id = ? AND deleted_at IS NULL`,
    ).run(name?.trim() ?? null, color ?? null, sortOrder ?? null, isActive ?? null, id);
    const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    return res.json({ category });
  });

  router.delete('/categories/:id', requirePermission('menu.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    db.prepare(`UPDATE categories SET deleted_at = datetime('now'), is_active = 0 WHERE id = ?`).run(id);
    logAudit(db, {
      userId: req.user!.sub,
      action: 'CATEGORY_ARCHIVE',
      entityType: 'category',
      entityId: id,
    });
    return res.json({ deleted: true });
  });

  // Products
  router.get('/products', (req, res) => {
    const includeInactive = req.query.includeInactive === '1';
    const where = includeInactive
      ? 'WHERE p.deleted_at IS NULL'
      : 'WHERE p.deleted_at IS NULL AND p.is_active = 1';
    const products = db
      .prepare(
        `SELECT p.*, c.name AS category_name, c.color AS category_color
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         ${where}
         ORDER BY c.sort_order ASC, p.name ASC`,
      )
      .all();
    return res.json({ products });
  });

  router.post('/products', requirePermission('menu.manage'), (req: AuthedRequest, res) => {
    const { categoryId, name, sku, priceCents, imagePath } = req.body as {
      categoryId?: number | null;
      name?: string;
      sku?: string;
      priceCents?: number;
      imagePath?: string;
    };
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Nom du produit requis.' });
    }
    if (typeof priceCents !== 'number' || priceCents < 0 || !Number.isInteger(priceCents)) {
      return res.status(400).json({ error: 'Prix invalide (en centimes).' });
    }

    const info = db
      .prepare(
        `INSERT INTO products (category_id, name, sku, price_cents, image_path)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(categoryId ?? null, name.trim(), sku?.trim() || null, priceCents, imagePath || null);

    logAudit(db, {
      userId: req.user!.sub,
      action: 'PRODUCT_CREATE',
      entityType: 'product',
      entityId: info.lastInsertRowid as number,
      details: { name: name.trim(), priceCents },
    });

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(info.lastInsertRowid);
    return res.status(201).json({ product });
  });

  router.put('/products/:id', requirePermission('menu.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { categoryId, name, sku, priceCents, isActive } = req.body as {
      categoryId?: number | null;
      name?: string;
      sku?: string;
      priceCents?: number;
      isActive?: number;
    };
    db.prepare(
      `UPDATE products
       SET category_id = COALESCE(?, category_id),
           name = COALESCE(?, name),
           sku = COALESCE(?, sku),
           price_cents = COALESCE(?, price_cents),
           is_active = COALESCE(?, is_active),
           updated_at = datetime('now')
       WHERE id = ? AND deleted_at IS NULL`,
    ).run(categoryId ?? null, name?.trim() ?? null, sku ?? null, priceCents ?? null, isActive ?? null, id);

    logAudit(db, {
      userId: req.user!.sub,
      action: 'PRODUCT_UPDATE',
      entityType: 'product',
      entityId: id,
      details: { name, priceCents, isActive },
    });

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    return res.json({ product });
  });

  router.delete('/products/:id', requirePermission('menu.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    db.prepare(`UPDATE products SET deleted_at = datetime('now'), is_active = 0 WHERE id = ?`).run(id);
    logAudit(db, {
      userId: req.user!.sub,
      action: 'PRODUCT_ARCHIVE',
      entityType: 'product',
      entityId: id,
    });
    return res.json({ deleted: true });
  });

  return router;
}
