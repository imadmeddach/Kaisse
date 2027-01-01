import { X } from 'lucide-react';
import { formatMoney, formatDateTimeFr } from '../../utils/format';
import { useI18n } from '../../i18n';
import { useAuthStore } from '../../store/useAuthStore';

interface XReportModalProps {
  open: boolean;
  shift: {
    id: number;
    business_date: string;
    shift_number: number;
    opened_at: string;
    opened_by_name?: string;
    opening_cash_cents: number;
  };
  totals: {
    orderCount: number;
    grossSalesCents: number;
    netSalesCents: number;
    refundsTotalCents: number;
    cashSalesCents: number;
    cardSalesCents: number;
    cashInCents: number;
    cashOutCents: number;
    refundsCashCents: number;
    expectedCashCents: number;
  };
  onClose: () => void;
}

export function XReportModal({ open, shift, totals, onClose }: XReportModalProps) {
  const { t } = useI18n();
  const currency = useAuthStore((s) => s.settings.currency);

  if (!open) return null;

  const rows = [
    ['Date / Shift', `${shift.business_date} (#${shift.shift_number})`],
    ['Ouvert le', formatDateTimeFr(shift.opened_at)],
    ['Nombre de tickets', String(totals.orderCount)],
    ['Ventes brutes', formatMoney(totals.grossSalesCents, currency)],
    ['Remboursements', `-${formatMoney(totals.refundsTotalCents, currency)}`],
    ['Ventes nettes', formatMoney(totals.netSalesCents, currency)],
    ['Fond de caisse', formatMoney(shift.opening_cash_cents, currency)],
    ['Encaissé Espèces', formatMoney(totals.cashSalesCents, currency)],
    ['Encaissé Carte', formatMoney(totals.cardSalesCents, currency)],
    ['Entrées caisse (+)', formatMoney(totals.cashInCents, currency)],
    ['Sorties caisse (-)', `-${formatMoney(totals.cashOutCents, currency)}`],
  ];

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-5 shadow-lg space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold">{t.shift.xReportTitle}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="rounded-xl border border-[var(--kaiss-border)] divide-y divide-[var(--kaiss-border)] text-sm">
          {rows.map(([label, val]) => (
            <div key={label} className="flex justify-between px-3.5 py-2.5">
              <span className="text-[var(--kaiss-ink-muted)]">{label}</span>
              <span className="font-num font-semibold">{val}</span>
            </div>
          ))}
          <div className="flex justify-between px-3.5 py-3 bg-emerald-50">
            <span className="font-bold text-emerald-900">{t.shift.expectedCash}</span>
            <span className="font-num font-extrabold text-emerald-700">
              {formatMoney(totals.expectedCashCents, currency)}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full h-12 rounded-lg border border-[var(--kaiss-border)] font-semibold cursor-pointer"
        >
          Fermer
        </button>
      </div>
    </div>
  );
}
