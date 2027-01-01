import type { DatabaseSync } from 'node:sqlite';

export function logAudit(
  db: DatabaseSync,
  params: {
    userId?: number | null;
    approvedBy?: number | null;
    action: string;
    entityType?: string | null;
    entityId?: number | null;
    details?: Record<string, unknown> | null;
  },
): void {
  db.prepare(
    `INSERT INTO audit_logs (user_id, approved_by, action, entity_type, entity_id, details_json)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    params.userId ?? null,
    params.approvedBy ?? null,
    params.action,
    params.entityType ?? null,
    params.entityId ?? null,
    params.details ? JSON.stringify(params.details) : null,
  );
}
