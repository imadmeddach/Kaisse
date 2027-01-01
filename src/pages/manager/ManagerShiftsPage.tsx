import { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { formatMoney, formatDateTimeFr } from '../../utils/format';
import { useAuthStore } from '../../store/useAuthStore';

interface ShiftHistoryRow {
  id: number;
  business_date: string;
  shift_number: number;
  status: 'open' | 'closed';
  opened_by_name: string;
  closed_by_name: string | null;
  opened_at: string;
  closed_at: string | null;
  opening_cash_cents: number;
  expected_cash_cents: number | null;
  counted_cash_cents: number | null;
  difference_cents: number | null;
  closing_note: string | null;
  close_type?: 'passation' | 'cloture';
}

export function ManagerShiftsPage() {
  const currency = useAuthStore((s) => s.settings.currency);
  const [shifts, setShifts] = useState<ShiftHistoryRow[]>([]);

  useEffect(() => {
    apiFetch<{ shifts: ShiftHistoryRow[] }>('/shifts?limit=40')
      .then((res) => setShifts(res.shifts))
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-3">
      <h2 className="text-lg font-bold">Historique des Clôturages</h2>
      {shifts.length === 0 ? (
        <p className="text-sm text-[var(--kaiss-ink-muted)]">Aucun shift enregistré.</p>
      ) : (
        shifts.map((s) => (
          <div
            key={s.id}
            className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-4 space-y-2"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm">
                {s.business_date} · Shift #{s.shift_number}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                  s.status === 'open'
                    ? 'bg-emerald-50 text-emerald-700'
                    : s.close_type === 'passation'
                      ? 'bg-blue-50 text-blue-700'
                      : 'bg-slate-100 text-slate-700'
                }`}
              >
                {s.status === 'open'
                  ? 'Ouvert'
                  : s.close_type === 'passation'
                    ? 'Passation'
                    : 'Clôturage (Z)'}
              </span>
            </div>
            <div className="text-xs text-[var(--kaiss-ink-muted)] flex justify-between">
              <span>Ouvert : {s.opened_by_name}</span>
              <span>{formatDateTimeFr(s.opened_at)}</span>
            </div>
            {s.status === 'closed' && (
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--kaiss-border)] text-xs">
                <div>
                  <span className="text-[var(--kaiss-ink-muted)] block">Attendu</span>
                  <span className="font-num font-bold">
                    {formatMoney(s.expected_cash_cents ?? 0, currency)}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--kaiss-ink-muted)] block">Compté</span>
                  <span className="font-num font-bold">
                    {formatMoney(s.counted_cash_cents ?? 0, currency)}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--kaiss-ink-muted)] block">Écart</span>
                  <span
                    className={`font-num font-extrabold ${
                      (s.difference_cents ?? 0) === 0 ? 'text-emerald-600' : 'text-amber-600'
                    }`}
                  >
                    {(s.difference_cents ?? 0) > 0 ? '+' : ''}
                    {formatMoney(s.difference_cents ?? 0, currency)}
                  </span>
                </div>
              </div>
            )}
            {s.closing_note && (
              <p className="text-xs italic text-[var(--kaiss-ink-muted)]">Note : {s.closing_note}</p>
            )}
          </div>
        ))
      )}
    </div>
  );
}
