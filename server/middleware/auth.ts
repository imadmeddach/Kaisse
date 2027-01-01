import type { Request, Response, NextFunction } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { verifyJwt, verifySecret, type JwtPayload } from '../utils/crypto.js';

export type Role = 'owner' | 'manager' | 'cashier';

export type PermissionKey =
  | 'shift.open'
  | 'order.create'
  | 'order.view_own_shift'
  | 'order.view_all'
  | 'order.discount'
  | 'order.refund'
  | 'cash.move'
  | 'shift.close_own'
  | 'shift.close_any'
  | 'customer.write'
  | 'customer.delete'
  | 'menu.manage'
  | 'store.configure'
  | 'user.manage_cashiers'
  | 'user.manage_managers'
  | 'audit.view'
  | 'remote.access'
  | 'backup.trigger';

const ROLE_PERMISSIONS: Record<Role, Set<PermissionKey>> = {
  cashier: new Set([
    'shift.open',
    'order.create',
    'order.view_own_shift',
    'cash.move',
    'shift.close_own',
    'customer.write',
  ]),
  manager: new Set([
    'shift.open',
    'order.create',
    'order.view_own_shift',
    'order.view_all',
    'order.discount',
    'order.refund',
    'cash.move',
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
    'order.view_own_shift',
    'order.view_all',
    'order.discount',
    'order.refund',
    'cash.move',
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

export function hasPermission(role: Role, perm: PermissionKey): boolean {
  return ROLE_PERMISSIONS[role]?.has(perm) ?? false;
}

export interface AuthedRequest extends Request {
  user?: JwtPayload;
}

export function requireAuth(db: DatabaseSync) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentification requise.' });
    }
    const token = authHeader.slice(7).trim();
    const payload = verifyJwt(token);
    if (!payload) {
      return res.status(401).json({ error: 'Session expirée ou invalide.' });
    }

    const activeUser = db
      .prepare('SELECT id, role, is_active, deleted_at FROM users WHERE id = ?')
      .get(payload.sub) as
      | { id: number; role: Role; is_active: number; deleted_at: string | null }
      | undefined;

    if (!activeUser || activeUser.is_active !== 1 || activeUser.deleted_at) {
      return res.status(401).json({ error: 'Compte désactivé ou supprimé.' });
    }

    req.user = { ...payload, role: activeUser.role };
    return next();
  };
}

export function requirePermission(perm: PermissionKey) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentification requise.' });
    }
    if (!hasPermission(req.user.role, perm)) {
      return res.status(403).json({ error: 'Permission refusée pour votre rôle.' });
    }
    return next();
  };
}

export function verifySupervisorPin(
  db: DatabaseSync,
  pin: string | undefined,
): { id: number; fullName: string; role: Role } | null {
  if (!pin) return null;
  const supervisors = db
    .prepare(
      `SELECT id, full_name, role, pin_hash FROM users
       WHERE role IN ('owner', 'manager') AND is_active = 1 AND deleted_at IS NULL`,
    )
    .all() as Array<{ id: number; full_name: string; role: Role; pin_hash: string }>;

  for (const sup of supervisors) {
    if (verifySecret(pin, sup.pin_hash)) {
      return { id: sup.id, fullName: sup.full_name, role: sup.role };
    }
  }
  return null;
}
