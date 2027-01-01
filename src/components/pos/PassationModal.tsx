import { useState } from 'react';
import { ArrowRightLeft, CheckCircle2, X } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { formatMoney, parseDirhamsToCents } from '../../utils/format';
import { useAuthStore } from '../../store/useAuthStore';

interface PassationModalProps {
  open: boolean;
  shiftId: number;
  onClose: () => void;
  onDone: () => void;
}

export function PassationModal({ open, shiftId, onClose, onDone }: PassationModalProps) {
  const currency = useAuthStore((s) => s.settings.currency);
  const [countedStr, setCountedStr] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneAmount, setDoneAmount] = useState<number | null>(null);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const countedCashCents = parseDirhamsToCents(countedStr || '0');
      const res = await apiFetch<{ handedOverCashCents: number }>(`/shifts/${shiftId}/passation`, {
        method: 'POST',
        body: JSON.stringify({
          countedCashCents,
          closingNote: note.trim() || undefined,
        }),
      });
      setDoneAmount(res.handedOverCashCents);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-5 shadow-lg space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="w-5 h-5 text-[var(--kaiss-accent)]" />
            <h3 className="text-lg font-bold">Passation de caisse</h3>
          </div>
          {doneAmount === null && (
            <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {doneAmount !== null ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 flex items-center gap-3">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
              <div>
                <p className="font-bold text-emerald-900">Passation enregistrée</p>
                <p className="text-xs text-emerald-700">
                  Fond de caisse transmis au prochain shift :{' '}
                  <strong className="font-num">{formatMoney(doneAmount, currency)}</strong>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setDoneAmount(null);
                setCountedStr('');
                setNote('');
                onDone();
              }}
              className="w-full h-12 rounded-lg bg-[var(--kaiss-primary)] text-white font-bold cursor-pointer"
            >
              Terminer
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <p className="text-xs text-[var(--kaiss-ink-muted)]">
              Saisissez le montant total en espèces transmis au caissier suivant.
            </p>

            <div>
              <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
                Fond de caisse transmis ({currency})
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                required
                value={countedStr}
                onChange={(e) => setCountedStr(e.target.value)}
                placeholder="0.00"
                className="w-full h-12 rounded-lg border border-[var(--kaiss-border)] px-3 text-xl font-bold font-num bg-[var(--kaiss-canvas)]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
                Note (optionnel)
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ex: Passation shift matin"
                className="w-full h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm bg-[var(--kaiss-canvas)]"
              />
            </div>

            {error && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || countedStr === ''}
              className="w-full h-12 rounded-lg bg-[var(--kaiss-accent)] hover:bg-slate-900 disabled:opacity-40 text-white font-bold cursor-pointer"
            >
              {loading ? 'Enregistrement...' : 'Valider la passation'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
