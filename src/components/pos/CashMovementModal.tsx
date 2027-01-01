import { useState } from 'react';
import { X } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { parseDirhamsToCents } from '../../utils/format';
import { useI18n } from '../../i18n';
import { useAuthStore } from '../../store/useAuthStore';

interface CashMovementModalProps {
  open: boolean;
  shiftId: number;
  onClose: () => void;
  onSaved: () => void;
}

export function CashMovementModal({ open, shiftId, onClose, onSaved }: CashMovementModalProps) {
  const { t } = useI18n();
  const currency = useAuthStore((s) => s.settings.currency);
  const [type, setType] = useState<'cash_in' | 'cash_out'>('cash_out');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const amountCents = parseDirhamsToCents(amount);
    if (amountCents <= 0) {
      setError('Veuillez saisir un montant positif.');
      return;
    }
    setLoading(true);
    try {
      await apiFetch(`/shifts/${shiftId}/cash-movement`, {
        method: 'POST',
        body: JSON.stringify({ type, amountCents, reason }),
      });
      setAmount('');
      setReason('');
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4">
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-5 shadow-lg space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold">{t.shift.moveTitle}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setType('cash_in')}
            className={`h-12 rounded-lg font-semibold text-sm border cursor-pointer ${
              type === 'cash_in'
                ? 'bg-emerald-50 border-emerald-500 text-emerald-700'
                : 'border-[var(--kaiss-border)] text-[var(--kaiss-ink-muted)]'
            }`}
          >
            {t.shift.cashIn}
          </button>
          <button
            type="button"
            onClick={() => setType('cash_out')}
            className={`h-12 rounded-lg font-semibold text-sm border cursor-pointer ${
              type === 'cash_out'
                ? 'bg-purple-50 border-purple-500 text-purple-700'
                : 'border-[var(--kaiss-border)] text-[var(--kaiss-ink-muted)]'
            }`}
          >
            {t.shift.cashOut}
          </button>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
            {t.shift.amount} ({currency})
          </label>
          <input
            type="number"
            step="0.5"
            min="0.5"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="50.00"
            className="w-full h-12 rounded-lg border border-[var(--kaiss-border)] px-3 text-lg font-bold font-num bg-[var(--kaiss-canvas)]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
            {t.shift.reason}
          </label>
          <input
            type="text"
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ex: Achat lait / Appoint monnaie"
            className="w-full h-12 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm bg-[var(--kaiss-canvas)]"
          />
        </div>

        {error && (
          <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full h-12 rounded-lg bg-[var(--kaiss-primary)] hover:bg-[var(--kaiss-primary-hover)] text-white font-bold cursor-pointer disabled:opacity-50"
        >
          {t.shift.saveMove}
        </button>
      </form>
    </div>
  );
}
