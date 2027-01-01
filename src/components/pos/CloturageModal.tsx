import { useState } from 'react';
import { Lock, X, CheckCircle2 } from 'lucide-react';
import { apiFetch, ApiError } from '../../api/client';
import { formatMoney, parseDirhamsToCents } from '../../utils/format';
import { PinOverrideModal } from '../common/PinOverrideModal';
import { useI18n } from '../../i18n';
import { useAuthStore } from '../../store/useAuthStore';

interface ShiftTotals {
  orderCount: number;
  grossSalesCents: number;
  netSalesCents: number;
  cashSalesCents: number;
  cardSalesCents: number;
  cashInCents: number;
  cashOutCents: number;
  refundsCashCents: number;
  expectedCashCents: number;
}

interface CloturageModalProps {
  open: boolean;
  shiftId: number;
  openingCashCents: number;
  totals: ShiftTotals;
  onClose: () => void;
  onClosed: () => void;
}

export function CloturageModal({
  open,
  shiftId,
  openingCashCents,
  totals,
  onClose,
  onClosed,
}: CloturageModalProps) {
  const { t } = useI18n();
  const settings = useAuthStore((s) => s.settings);
  const [countedStr, setCountedStr] = useState('');
  const [closingNote, setClosingNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [overrideNeeded, setOverrideNeeded] = useState(false);
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [closedResult, setClosedResult] = useState<{
    difference_cents: number;
    expected_cash_cents: number;
    counted_cash_cents: number;
    record_hash: string;
    telegramSent?: boolean;
  } | null>(null);

  if (!open) return null;

  const isBlind = settings.blind_closing === 1;
  const countedCents = parseDirhamsToCents(countedStr || '0');
  const liveDiff = countedCents - totals.expectedCashCents;

  const submit = async (overridePin?: string) => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        shift: {
          difference_cents: number;
          expected_cash_cents: number;
          counted_cash_cents: number;
          record_hash: string;
        };
        telegramBackup?: { sent: boolean };
      }>(`/shifts/${shiftId}/close`, {
        method: 'POST',
        body: JSON.stringify({
          countedCashCents: countedCents,
          closingNote: closingNote.trim() || undefined,
          overridePin,
        }),
      });
      setOverrideNeeded(false);
      setClosedResult({
        ...res.shift,
        telegramSent: res.telegramBackup?.sent,
      });
    } catch (err) {
      if (err instanceof ApiError && err.requiresOverride) {
        setOverrideNeeded(true);
        if (overridePin) setOverrideError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Erreur');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-5 shadow-lg space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock className="w-5 h-5 text-[var(--kaiss-accent)]" />
            <h3 className="text-lg font-bold">{t.shift.closeTitle}</h3>
          </div>
          {!closedResult && (
            <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {closedResult ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 flex items-center gap-3">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
              <div>
                <p className="font-bold text-emerald-900">Shift clôturé et verrouillé</p>
                <p className="text-xs text-emerald-700 font-num">
                  Hash : {closedResult.record_hash.slice(0, 20)}...
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--kaiss-border)] p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-[var(--kaiss-ink-muted)]">{t.shift.expectedCash}</span>
                <span className="font-bold font-num">
                  {formatMoney(closedResult.expected_cash_cents, settings.currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--kaiss-ink-muted)]">{t.shift.countedCash}</span>
                <span className="font-bold font-num">
                  {formatMoney(closedResult.counted_cash_cents, settings.currency)}
                </span>
              </div>
              <div className="flex justify-between border-t border-[var(--kaiss-border)] pt-2">
                <span className="font-bold">{t.shift.difference}</span>
                <span
                  className={`font-extrabold font-num ${
                    closedResult.difference_cents === 0
                      ? 'text-emerald-600'
                      : 'text-amber-600'
                  }`}
                >
                  {closedResult.difference_cents > 0 ? '+' : ''}
                  {formatMoney(closedResult.difference_cents, settings.currency)}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onClosed}
              className="w-full h-12 rounded-lg bg-[var(--kaiss-primary)] text-white font-bold cursor-pointer"
            >
              Terminer
            </button>
          </div>
        ) : (
          <>
            {isBlind && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-medium text-amber-800">
                {t.shift.blindNotice}
              </div>
            )}

            <div className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-canvas)] p-3 space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-[var(--kaiss-ink-muted)]">Fond de caisse</span>
                <span className="font-num font-semibold">{formatMoney(openingCashCents, settings.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--kaiss-ink-muted)]">Tickets</span>
                <span className="font-num font-semibold">{totals.orderCount}</span>
              </div>
              {!isBlind && (
                <div className="flex justify-between border-t border-[var(--kaiss-border)] pt-1.5">
                  <span className="font-bold">{t.shift.expectedCash}</span>
                  <span className="font-num font-extrabold">
                    {formatMoney(totals.expectedCashCents, settings.currency)}
                  </span>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
                {t.shift.countedCash} ({settings.currency})
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={countedStr}
                onChange={(e) => setCountedStr(e.target.value)}
                placeholder="0.00"
                className="w-full h-12 rounded-lg border border-[var(--kaiss-border)] px-3 text-xl font-bold font-num bg-[var(--kaiss-canvas)]"
              />
            </div>

            {!isBlind && countedStr !== '' && (
              <div className="flex justify-between text-sm px-1">
                <span className="text-[var(--kaiss-ink-muted)]">{t.shift.difference}</span>
                <span className={`font-bold font-num ${liveDiff === 0 ? 'text-emerald-600' : 'text-amber-600'}`}>
                  {liveDiff > 0 ? '+' : ''}
                  {formatMoney(liveDiff, settings.currency)}
                </span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
                {t.shift.closingNote}
              </label>
              <textarea
                rows={2}
                value={closingNote}
                onChange={(e) => setClosingNote(e.target.value)}
                placeholder="Commentaire optionnel"
                className="w-full rounded-lg border border-[var(--kaiss-border)] p-2.5 text-sm bg-[var(--kaiss-canvas)]"
              />
            </div>

            {error && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={loading || countedStr === ''}
              onClick={() => submit()}
              className="w-full h-12 rounded-lg bg-[var(--kaiss-accent)] hover:bg-slate-900 disabled:opacity-40 text-white font-bold cursor-pointer"
            >
              {loading ? 'Clôture en cours...' : t.shift.closeConfirm}
            </button>
          </>
        )}
      </div>

      <PinOverrideModal
        open={overrideNeeded}
        reasonText="Écart de caisse ou clôture par un autre utilisateur"
        error={overrideError}
        onCancel={() => {
          setOverrideNeeded(false);
          setOverrideError(null);
        }}
        onConfirm={(pin) => submit(pin)}
      />
    </div>
  );
}
