import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { apiFetch, ApiError } from '../../api/client';
import { formatMoney, parseDirhamsToCents } from '../../utils/format';
import { Numpad } from '../common/Numpad';
import { PinOverrideModal } from '../common/PinOverrideModal';
import { useI18n } from '../../i18n';
import { useAuthStore } from '../../store/useAuthStore';

interface OpenShiftModalProps {
  open: boolean;
  onClose: () => void;
  onOpened: () => void;
}

export function OpenShiftModal({ open, onClose, onOpened }: OpenShiftModalProps) {
  const { t } = useI18n();
  const currency = useAuthStore((s) => s.settings.currency);
  const role = useAuthStore((s) => s.user?.role);
  const [amountStr, setAmountStr] = useState('200');
  const [passationCash, setPassationCash] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [overrideNeeded, setOverrideNeeded] = useState(false);
  const [overrideError, setOverrideError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    apiFetch<{ lastPassation: { counted_cash_cents: number } | null }>('/shifts/last-passation')
      .then((res) => {
        if (res.lastPassation) {
          setPassationCash(res.lastPassation.counted_cash_cents);
          setAmountStr((res.lastPassation.counted_cash_cents / 100).toFixed(2).replace(/\.00$/, ''));
        } else {
          setPassationCash(null);
        }
      })
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  const isLockedByPassation = passationCash !== null && role === 'cashier';

  const submit = async (overridePin?: string) => {
    setError(null);
    setLoading(true);
    try {
      await apiFetch('/shifts/open', {
        method: 'POST',
        body: JSON.stringify({
          openingCashCents: parseDirhamsToCents(amountStr || '0'),
          overridePin,
        }),
      });
      setOverrideNeeded(false);
      onOpened();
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
      <div className="w-full max-w-sm rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-5 shadow-lg">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-bold">{t.shift.openTitle}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
          {t.shift.openingFloat} ({currency})
        </label>
        {isLockedByPassation ? (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-3 mb-3 text-xs text-emerald-800">
            Fond de caisse repris automatiquement de la passation précédente :{' '}
            <strong className="font-num text-sm">{formatMoney(passationCash, currency)}</strong>
          </div>
        ) : (
          <>
            <div className="h-14 rounded-lg border border-[var(--kaiss-border)] bg-[var(--kaiss-canvas)] px-4 flex items-center justify-between mb-3">
              <span className="text-2xl font-extrabold font-num">{amountStr || '0'}</span>
              <span className="text-sm font-bold text-[var(--kaiss-ink-muted)]">{currency}</span>
            </div>
            <Numpad value={amountStr} onChange={setAmountStr} allowDecimal />
          </>
        )}

        {error && (
          <div className="mb-3 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        <button
          type="button"
          disabled={loading}
          onClick={() => submit()}
          className="mt-3 w-full h-14 rounded-lg bg-[var(--kaiss-primary)] hover:bg-[var(--kaiss-primary-hover)] text-white font-bold text-base cursor-pointer disabled:opacity-50"
        >
          {t.shift.openConfirm}
        </button>
      </div>

      <PinOverrideModal
        open={overrideNeeded}
        reasonText="Limite quotidienne de shifts atteinte"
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
