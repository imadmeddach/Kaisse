import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, Users, UserCheck, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { formatMoney, formatDateTimeFr } from '../../utils/format';
import { useAuthStore } from '../../store/useAuthStore';
import { useI18n } from '../../i18n';

interface DashboardSummary {
  date: string;
  todayStats: {
    sale_count: number;
    refund_count: number;
    gross_sales_cents: number;
    net_sales_cents: number;
    cash_total_cents: number;
    card_total_cents: number;
  };
  activeShift: {
    id: number;
    shift_number: number;
    opened_by_name: string;
    opened_at: string;
    totals: {
      expectedCashCents: number;
      orderCount: number;
    };
  } | null;
}

export function ManagerLivePage() {
  const { t } = useI18n();
  const currency = useAuthStore((s) => s.settings.currency);
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<DashboardSummary>('/dashboard/summary');
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">Activité du jour ({data?.date ?? '—'})</h2>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="h-9 px-3 rounded-lg border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {t.manager.refresh}
        </button>
      </div>

      {/* 2x2 KPIs */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-4">
          <p className="text-xs font-semibold text-[var(--kaiss-ink-muted)]">{t.manager.salesToday}</p>
          <p className="mt-1 text-2xl font-extrabold font-num text-[var(--kaiss-primary)]">
            {formatMoney(data?.todayStats.net_sales_cents ?? 0, currency)}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-4">
          <p className="text-xs font-semibold text-[var(--kaiss-ink-muted)]">{t.manager.ordersToday}</p>
          <p className="mt-1 text-2xl font-extrabold font-num">
            {data?.todayStats.sale_count ?? 0}
            {(data?.todayStats.refund_count ?? 0) > 0 && (
              <span className="ml-2 text-xs text-red-600">
                ({data?.todayStats.refund_count} remb.)
              </span>
            )}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-4">
          <p className="text-xs font-semibold text-[var(--kaiss-ink-muted)]">{t.manager.cashToday}</p>
          <p className="mt-1 text-xl font-bold font-num">
            {formatMoney(data?.todayStats.cash_total_cents ?? 0, currency)}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-4">
          <p className="text-xs font-semibold text-[var(--kaiss-ink-muted)]">{t.manager.cardToday}</p>
          <p className="mt-1 text-xl font-bold font-num text-blue-600">
            {formatMoney(data?.todayStats.card_total_cents ?? 0, currency)}
          </p>
        </div>
      </div>

      {/* Active Shift Card */}
      <div className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-4">
        <h3 className="text-sm font-bold mb-2">Shift en cours</h3>
        {data?.activeShift ? (
          <div className="space-y-1 text-sm">
            <div className="flex justify-between">
              <span className="text-[var(--kaiss-ink-muted)]">Caissier</span>
              <span className="font-semibold">
                {data.activeShift.opened_by_name} (Shift #{data.activeShift.shift_number})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--kaiss-ink-muted)]">Ouvert le</span>
              <span className="font-num text-xs">{formatDateTimeFr(data.activeShift.opened_at)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--kaiss-ink-muted)]">Caisse attendue</span>
              <span className="font-num font-bold text-[var(--kaiss-primary)]">
                {formatMoney(data.activeShift.totals.expectedCashCents, currency)}
              </span>
            </div>
          </div>
        ) : (
          <p className="text-sm text-[var(--kaiss-ink-muted)]">Aucun shift ouvert actuellement.</p>
        )}
      </div>

      {/* Quick Admin Links */}
      <div className="grid grid-cols-3 gap-2.5">
        <Link
          to="/manager/customers"
          className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-3.5 flex flex-col items-center gap-1.5 text-center hover:border-[var(--kaiss-primary)]"
        >
          <Users className="w-5 h-5 text-[var(--kaiss-accent)]" />
          <span className="text-xs font-bold">Clients</span>
        </Link>
        <Link
          to="/manager/users"
          className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-3.5 flex flex-col items-center gap-1.5 text-center hover:border-[var(--kaiss-primary)]"
        >
          <UserCheck className="w-5 h-5 text-[var(--kaiss-accent)]" />
          <span className="text-xs font-bold">Équipe & PIN</span>
        </Link>
        <Link
          to="/manager/audit"
          className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-3.5 flex flex-col items-center gap-1.5 text-center hover:border-[var(--kaiss-primary)]"
        >
          <ShieldAlert className="w-5 h-5 text-[var(--kaiss-accent)]" />
          <span className="text-xs font-bold">Journal Audit</span>
        </Link>
      </div>
    </div>
  );
}
