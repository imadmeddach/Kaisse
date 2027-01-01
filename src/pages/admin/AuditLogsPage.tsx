import { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { formatDateTimeFr } from '../../utils/format';

interface AuditRow {
  id: number;
  action: string;
  user_name: string | null;
  approved_by_name: string | null;
  entity_type: string | null;
  entity_id: number | null;
  details_json: string | null;
  created_at: string;
}

export function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditRow[]>([]);

  useEffect(() => {
    apiFetch<{ logs: AuditRow[] }>('/audit-logs?limit=100')
      .then((res) => setLogs(res.logs))
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-3">
      <h2 className="text-lg font-bold">Journal d’Audit (Immuable)</h2>
      <div className="space-y-2">
        {logs.map((l) => (
          <div
            key={l.id}
            className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-3 text-xs space-y-1"
          >
            <div className="flex items-center justify-between">
              <span className="font-num font-bold text-[var(--kaiss-accent)]">{l.action}</span>
              <span className="text-[var(--kaiss-ink-muted)]">{formatDateTimeFr(l.created_at)}</span>
            </div>
            <p className="text-[var(--kaiss-ink-muted)]">
              Par : <span className="font-semibold text-[var(--kaiss-ink)]">{l.user_name ?? 'Système'}</span>
              {l.approved_by_name ? ` · Validé par : ${l.approved_by_name}` : ''}
            </p>
            {l.details_json && (
              <p className="font-num text-[11px] text-[var(--kaiss-subtle)] break-all">
                {l.details_json}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
