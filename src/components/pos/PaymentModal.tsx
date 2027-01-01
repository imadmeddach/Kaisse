import { useState, useEffect } from 'react';
import { Banknote, CreditCard, SplitSquareHorizontal, X } from 'lucide-react';
import { formatMoney, parseDirhamsToCents } from '../../utils/format';
import { Numpad } from '../common/Numpad';
import { useI18n } from '../../i18n';
import { useAuthStore } from '../../store/useAuthStore';

interface PaymentModalProps {
  open: boolean;
  totalCents: number;
  loading?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (params: {
    paymentMethod: 'cash' | 'card' | 'mixed';
    cashPaidCents: number;
    cardPaidCents: number;
  }) => void;
}

export function PaymentModal({
  open,
  totalCents,
  loading,
  error,
  onClose,
  onConfirm,
}: PaymentModalProps) {
  const { t } = useI18n();
  const currency = useAuthStore((s) => s.settings.currency);
  const [method, setMethod] = useState<'cash' | 'card' | 'mixed'>('cash');
  const [cashStr, setCashStr] = useState('');
  const [cardStr, setCardStr] = useState('');

  useEffect(() => {
    if (open) {
      setMethod('cash');
      setCashStr((totalCents / 100).toFixed(2).replace(/\.00$/, ''));
      setCardStr('0');
    }
  }, [open, totalCents]);

  if (!open) return null;

  const cashCents = method === 'card' ? 0 : parseDirhamsToCents(cashStr || '0');
  const cardCents =
    method === 'card'
      ? totalCents
      : method === 'mixed'
        ? parseDirhamsToCents(cardStr || '0')
        : 0;

  const totalPaid = cashCents + cardCents;
  const changeCents = method === 'card' ? 0 : Math.max(0, totalPaid - totalCents);
  const isEnough = totalPaid >= totalCents;

  const quickBills = [2000, 5000, 10000, 20000];

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-lg rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-5 shadow-lg">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-lg font-bold">{t.payment.title}</h3>
            <p className="text-2xl font-extrabold font-num text-[var(--kaiss-ink)]">
              {formatMoney(totalCents, currency)}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-slate-100 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Method Tabs */}
        <div className="grid grid-cols-3 gap-2 mb-4">
          {[
            { id: 'cash' as const, label: t.payment.cash, icon: Banknote },
            { id: 'card' as const, label: t.payment.card, icon: CreditCard },
            { id: 'mixed' as const, label: t.payment.mixed, icon: SplitSquareHorizontal },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = method === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMethod(tab.id)}
                className={`h-12 rounded-lg border font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer ${
                  active
                    ? 'bg-[var(--kaiss-primary-soft)] border-[var(--kaiss-primary)] text-[var(--kaiss-primary)]'
                    : 'border-[var(--kaiss-border)] text-[var(--kaiss-ink-muted)]'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {method !== 'card' && (
          <div className="space-y-3">
            {/* Quick Bills */}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setCashStr((totalCents / 100).toFixed(2).replace(/\.00$/, ''))}
                className="h-10 px-3 rounded-lg border border-[var(--kaiss-primary)] bg-[var(--kaiss-primary-soft)] text-[var(--kaiss-primary)] font-bold text-xs cursor-pointer"
              >
                {t.payment.exact}
              </button>
              {quickBills.map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setCashStr(String(b / 100))}
                  className="h-10 px-3 rounded-lg border border-[var(--kaiss-border)] font-num font-bold text-xs hover:bg-slate-50 cursor-pointer"
                >
                  {b / 100} {currency}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
                  {t.payment.receivedCash} ({currency})
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={cashStr}
                  onChange={(e) => setCashStr(e.target.value)}
                  className="w-full h-12 rounded-lg border border-[var(--kaiss-border)] px-3 text-xl font-bold font-num bg-[var(--kaiss-canvas)]"
                />
              </div>
              {method === 'mixed' ? (
                <div>
                  <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
                    {t.payment.cardAmount} ({currency})
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={cardStr}
                    onChange={(e) => setCardStr(e.target.value)}
                    className="w-full h-12 rounded-lg border border-[var(--kaiss-border)] px-3 text-xl font-bold font-num bg-[var(--kaiss-canvas)]"
                  />
                </div>
              ) : (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 flex flex-col justify-center">
                  <span className="text-[11px] font-semibold text-emerald-700">{t.payment.changeDue}</span>
                  <span className="text-xl font-extrabold font-num text-emerald-700">
                    {formatMoney(changeCents, currency)}
                  </span>
                </div>
              )}
            </div>

            <Numpad value={cashStr} onChange={setCashStr} allowDecimal />
          </div>
        )}

        {method === 'card' && (
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-center my-4">
            <p className="text-sm font-semibold text-blue-800">
              Paiement par carte bancaire :{' '}
              <span className="font-num font-extrabold">{formatMoney(totalCents, currency)}</span>
            </p>
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 mt-4">
          <button
            type="button"
            onClick={onClose}
            className="h-14 rounded-lg border border-[var(--kaiss-border)] font-semibold cursor-pointer"
          >
            {t.payment.cancel}
          </button>
          <button
            type="button"
            disabled={!isEnough || loading}
            onClick={() =>
              onConfirm({
                paymentMethod: method,
                cashPaidCents: cashCents,
                cardPaidCents: cardCents,
              })
            }
            className="h-14 rounded-lg bg-[var(--kaiss-primary)] hover:bg-[var(--kaiss-primary-hover)] disabled:opacity-40 text-white font-bold cursor-pointer"
          >
            {loading ? 'Validation...' : t.payment.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}
