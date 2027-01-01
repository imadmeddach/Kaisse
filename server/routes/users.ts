import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  requireAuth,
  requirePermission,
  hasPermission,
  type AuthedRequest,
  type Role,
} from '../middleware/auth.js';
import { hashSecret } from '../utils/crypto.js';
import { logAudit } from '../utils/audit.js';

export function createUsersRouter(db: DatabaseSync): Router {
  const router = Router();
  router.use(requireAuth(db));
  router.use(requirePermission('user.manage_cashiers'));

  router.get('/', (_req, res) => {
    const users = db
      .prepare(
        `SELECT id, full_name, username, role, is_active, created_at
         FROM users
         WHERE deleted_at IS NULL
         ORDER BY CASE role WHEN 'owner' THEN 1 WHEN 'manager' THEN 2 ELSE 3 END, full_name`,
      )
      .all();
    return res.json({ users });
  });

  router.post('/', (req: AuthedRequest, res) => {
    const { fullName, username, role, pin, password } = req.body as {
      fullName?: string;
      username?: string;
      role?: Role;
      pin?: string;
      password?: string;
    };

    if (!fullName || !username || !role || !pin) {
      return res.status(400).json({ error: 'Nom, identifiant, rôle et code PIN requis.' });
    }
    if (!/^\d{4,6}$/.test(pin)) {
      return res.status(400).json({ error: 'Le code PIN doit contenir 4 à 6 chiffres.' });
    }
    if (role !== 'cashier' && !hasPermission(req.user!.role, 'user.manage_managers')) {
      return res.status(403).json({ error: 'Seul le Propriétaire peut créer un Responsable ou Propriétaire.' });
    }
    if (role === 'owner' && req.user!.role !== 'owner') {
      return res.status(403).json({ error: 'Action réservée au Propriétaire.' });
    }

    try {
      const info = db
        .prepare(
          `INSERT INTO users (full_name, username, role, password_hash, pin_hash, is_active)
           VALUES (?, ?, ?, ?, ?, 1)`,
        )
        .run(
          fullName.trim(),
          username.trim().toLowerCase(),
          role,
          password ? hashSecret(password) : null,
          hashSecret(pin),
        );

      logAudit(db, {
        userId: req.user!.sub,
        action: 'USER_CREATE',
        entityType: 'user',
        entityId: info.lastInsertRowid as number,
        details: { username: username.trim().toLowerCase(), role },
      });

      const user = db
        .prepare('SELECT id, full_name, username, role, is_active, created_at FROM users WHERE id = ?')
        .get(info.lastInsertRowid);
      return res.status(201).json({ user });
    } catch {
      return res.status(409).json({ error: 'Cet identifiant existe déjà.' });
    }
  });

  router.put('/:id', (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const target = db.prepare('SELECT id, role FROM users WHERE id = ? AND deleted_at IS NULL').get(id) as
      | { id: number; role: Role }
      | undefined;
    if (!target) {
      return res.status(404).json({ error: 'Utilisateur introuvable.' });
    }
    if (target.role !== 'cashier' && !hasPermission(req.user!.role, 'user.manage_managers')) {
      return res.status(403).json({ error: 'Seul le Propriétaire peut modifier un Responsable ou Propriétaire.' });
    }

    const { fullName, pin, password, isActive } = req.body as {
      fullName?: string;
      pin?: string;
      password?: string;
      isActive?: number;
    };

    if (pin && !/^\d{4,6}$/.test(pin)) {
      return res.status(400).json({ error: 'Le code PIN doit contenir 4 à 6 chiffres.' });
    }

    db.prepare(
      `UPDATE users
       SET full_name = COALESCE(?, full_name),
           pin_hash = COALESCE(?, pin_hash),
           password_hash = COALESCE(?, password_hash),
           is_active = COALESCE(?, is_active)
       WHERE id = ?`,
    ).run(
      fullName?.trim() ?? null,
      pin ? hashSecret(pin) : null,
      password ? hashSecret(password) : null,
      isActive ?? null,
      id,
    );

    logAudit(db, {
      userId: req.user!.sub,
      action: 'USER_UPDATE',
      entityType: 'user',
      entityId: id,
      details: { pinReset: Boolean(pin), isActive },
    });

    const user = db
      .prepare('SELECT id, full_name, username, role, is_active, created_at FROM users WHERE id = ?')
      .get(id);
    return res.json({ user });
  });

  return router;
}
