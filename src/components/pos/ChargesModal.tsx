import { useEffect, useState } from 'react';
import { Flame, X } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { parseDirhamsToCents } from '../../utils/format';
import { useAuthStore } from '../../store/useAuthStore';

interface ChargeType {
  id: number;
  name: string;
}

interface ChargesModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export function ChargesModal({ open, onClose, onSaved }: ChargesModalProps) {
  const currency = useAuthStore((s) => s.settings.currency);
  const [types, setTypes] = useState<ChargeType[]>([]);
  const [selectedTypeId, setSelectedTypeId] = useState<number | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    apiFetch<{ types: ChargeType[] }>('/charges/types')
      .then((res) => {
        setTypes(res.types);
        if (res.types.length > 0 && selectedTypeId === null) {
          setSelectedTypeId(res.types[0].id);
        }
      })
      .catch(() => {});
  }, [open, selectedTypeId]);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const amountCents = parseDirhamsToCents(amount);
    if (!selectedTypeId) {
      setError('Veuillez choisir un type de charge.');
      return;
    }
    if (amountCents <= 0) {
      setError('Veuillez saisir un montant positif.');
      return;
    }
    setLoading(true);
    try {
      await apiFetch('/charges', {
        method: 'POST',
        body: JSON.stringify({
          chargeTypeId: selectedTypeId,
          amountCents,
          note: note.trim() || undefined,
        }),
      });
      setAmount('');
      setNote('');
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
          <div className="flex items-center gap-2">
            <Flame className="w-5 h-5 text-purple-600" />
            <h3 className="text-lg font-bold">Saisir une Charge</h3>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {types.map((tp) => (
            <button
              key={tp.id}
              type="button"
              onClick={() => setSelectedTypeId(tp.id)}
              className={`h-12 rounded-lg font-bold text-sm border cursor-pointer ${
                selectedTypeId === tp.id
                  ? 'bg-purple-50 border-purple-500 text-purple-700'
                  : 'border-[var(--kaiss-border)] text-[var(--kaiss-ink-muted)]'
              }`}
            >
              {tp.name}
            </button>
          ))}
        </div>

        <div>
          <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
            Montant ({currency})
          </label>
          <input
            type="number"
            step="0.5"
            min="0.5"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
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
            placeholder="Ex: Bouteille de gaz / Facture"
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
          disabled={loading}
          className="w-full h-12 rounded-lg bg-[var(--kaiss-primary)] hover:bg-[var(--kaiss-primary-hover)] text-white font-bold cursor-pointer disabled:opacity-50"
        >
          {loading ? 'Enregistrement...' : 'Enregistrer la charge'}
        </button>
      </form>
    </div>
  );
}
