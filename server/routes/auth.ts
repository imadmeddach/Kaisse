import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { signJwt, verifySecret } from '../utils/crypto.js';
import { logAudit } from '../utils/audit.js';
import { requireAuth, verifySupervisorPin, type AuthedRequest, type Role } from '../middleware/auth.js';

interface UserRow {
  id: number;
  full_name: string;
  username: string;
  role: Role;
  password_hash: string | null;
  pin_hash: string;
  is_active: number;
  deleted_at: string | null;
}

export function createAuthRouter(db: DatabaseSync): Router {
  const router = Router();

  // Fast POS login via PIN (matching any active user or specific userId)
  router.post('/pin-login', (req, res) => {
    const { pin, userId } = req.body as { pin?: string; userId?: number };
    if (!pin || typeof pin !== 'string') {
      return res.status(400).json({ error: 'Code PIN requis.' });
    }

    const candidates = (
      userId
        ? db
            .prepare(
              'SELECT * FROM users WHERE id = ? AND is_active = 1 AND deleted_at IS NULL',
            )
            .all(userId)
        : db
            .prepare('SELECT * FROM users WHERE is_active = 1 AND deleted_at IS NULL')
            .all()
    ) as unknown as UserRow[];

    const matched = candidates.find((u) => verifySecret(pin, u.pin_hash));
    if (!matched) {
      logAudit(db, {
        userId: userId ?? null,
        action: 'LOGIN_FAILED',
        entityType: 'auth',
        details: { method: 'pin', userId: userId ?? null },
      });
      return res.status(401).json({ error: 'Code PIN incorrect.' });
    }

    const token = signJwt({
      sub: matched.id,
      username: matched.username,
      fullName: matched.full_name,
      role: matched.role,
    });

    logAudit(db, {
      userId: matched.id,
      action: 'LOGIN_SUCCESS',
      entityType: 'auth',
      details: { method: 'pin' },
    });

    return res.json({
      token,
      user: {
        id: matched.id,
        fullName: matched.full_name,
        username: matched.username,
        role: matched.role,
      },
    });
  });

  // Username + password login for remote Mobile Manager / Owner
  router.post('/login', (req, res) => {
    const { username, password } = req.body as { username?: string; password?: string };
    if (!username || !password) {
      return res.status(400).json({ error: 'Identifiant et mot de passe requis.' });
    }

    const user = db
      .prepare(
        'SELECT * FROM users WHERE username = ? AND is_active = 1 AND deleted_at IS NULL',
      )
      .get(username.trim()) as UserRow | undefined;

    if (!user || !user.password_hash || !verifySecret(password, user.password_hash)) {
      logAudit(db, {
        userId: user?.id ?? null,
        action: 'LOGIN_FAILED',
        entityType: 'auth',
        details: { method: 'password', username },
      });
      return res.status(401).json({ error: 'Identifiant ou mot de passe invalide.' });
    }

    const token = signJwt({
      sub: user.id,
      username: user.username,
      fullName: user.full_name,
      role: user.role,
    });

    logAudit(db, {
      userId: user.id,
      action: 'LOGIN_SUCCESS',
      entityType: 'auth',
      details: { method: 'password' },
    });

    return res.json({
      token,
      user: {
        id: user.id,
        fullName: user.full_name,
        username: user.username,
        role: user.role,
      },
    });
  });

  // Verify Manager/Owner PIN for a single restricted action
  router.post('/verify-override', requireAuth(db), (req: AuthedRequest, res) => {
    const { pin, reason } = req.body as { pin?: string; reason?: string };
    const supervisor = verifySupervisorPin(db, pin);
    if (!supervisor) {
      logAudit(db, {
        userId: req.user?.sub,
        action: 'PIN_OVERRIDE_FAILED',
        entityType: 'auth',
        details: { reason: reason ?? null },
      });
      return res.status(403).json({ error: 'Code PIN Responsable invalide.' });
    }
    return res.json({
      approved: true,
      supervisor,
    });
  });

  router.get('/me', requireAuth(db), (req: AuthedRequest, res) => {
    return res.json({
      user: {
        id: req.user!.sub,
        username: req.user!.username,
        fullName: req.user!.fullName,
        role: req.user!.role,
      },
    });
  });

  // Public list of active POS users (names & roles only, for PIN user picker)
  router.get('/pos-users', (_req, res) => {
    const users = db
      .prepare(
        `SELECT id, full_name, username, role
         FROM users
         WHERE is_active = 1 AND deleted_at IS NULL
         ORDER BY CASE role WHEN 'cashier' THEN 1 WHEN 'manager' THEN 2 ELSE 3 END, full_name`,
      )
      .all();
    return res.json({ users });
  });

  return router;
}
