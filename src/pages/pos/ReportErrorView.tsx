import { useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { apiFetch, ApiError } from '../../api/client';
import { PinOverrideModal } from '../../components/common/PinOverrideModal';
import { formatMoney } from '../../utils/format';
import { useAuthStore } from '../../store/useAuthStore';

const ERROR_PRESETS = [
  'Erreur de saisie (article ou quantité)',
  'Client a annulé sa commande',
  'Mauvais mode de paiement',
  'Doublon de ticket',
  'Autre erreur',
];

export function ReportErrorView({ onReported }: { onReported: () => void }) {
  const currency = useAuthStore((s) => s.settings.currency);
  const [receiptNumber, setReceiptNumber] = useState('');
  const [errorType, setErrorType] = useState(ERROR_PRESETS[0]);
  const [details, setDetails] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successOrder, setSuccessOrder] = useState<{
    receipt_number: number;
    total_cents: number;
  } | null>(null);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideError, setOverrideError] = useState<string | null>(null);

  const submit = async (overridePin?: string) => {
    const num = Number(receiptNumber.trim());
    if (!Number.isInteger(num) || num <= 0) {
      setError('Veuillez saisir un numéro de ticket valide.');
      return;
    }

    setError(null);
    setSuccessOrder(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ order: { receipt_number: number; total_cents: number } }>(
        '/orders/report-error',
        {
          method: 'POST',
          body: JSON.stringify({
            receiptNumber: num,
            errorType,
            details: details.trim() || undefined,
            overridePin,
          }),
        },
      );
      setSuccessOrder(res.order);
      setReceiptNumber('');
      setDetails('');
      setOverrideOpen(false);
      setOverrideError(null);
      onReported();
    } catch (err) {
      if (err instanceof ApiError && err.requiresOverride) {
        setOverrideOpen(true);
        if (overridePin) setOverrideError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Erreur');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-4 max-w-lg mx-auto">
      <div className="rounded-2xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold">Signaler une erreur / Annuler un ticket</h2>
            <p className="text-xs text-[var(--kaiss-ink-muted)]">
              Indiquez le numéro du ticket erroné et sélectionnez le motif.
            </p>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
            Numéro du ticket (ex: 12)
          </label>
          <input
            type="number"
            min="1"
            value={receiptNumber}
            onChange={(e) => setReceiptNumber(e.target.value)}
            placeholder="N° de ticket"
            className="w-full h-12 rounded-lg border border-[var(--kaiss-border)] px-3 text-lg font-bold font-num bg-[var(--kaiss-canvas)]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1.5">
            Type d’erreur
          </label>
          <div className="space-y-2">
            {ERROR_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setErrorType(preset)}
                className={`w-full h-11 px-3.5 rounded-lg border text-left text-sm font-medium cursor-pointer ${
                  errorType === preset
                    ? 'bg-[var(--kaiss-primary-soft)] border-[var(--kaiss-primary)] text-[var(--kaiss-primary)] font-bold'
                    : 'border-[var(--kaiss-border)] text-[var(--kaiss-ink)] hover:bg-slate-50'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
            Précisions (optionnel)
          </label>
          <input
            type="text"
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Ex: 2 cafés saisis au lieu de 1"
            className="w-full h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm bg-[var(--kaiss-canvas)]"
          />
        </div>

        {error && (
          <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        {successOrder && (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2.5 text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>
              Avoir <strong>#{successOrder.receipt_number}</strong> enregistré (
              <span className="font-num font-bold">
                {formatMoney(successOrder.total_cents, currency)}
              </span>
              ).
            </span>
          </div>
        )}

        <button
          type="button"
          disabled={loading || !receiptNumber.trim()}
          onClick={() => submit()}
          className="w-full h-12 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white font-bold text-sm cursor-pointer"
        >
          {loading ? 'Traitement...' : 'Valider l’annulation / l’avoir'}
        </button>
      </div>

      <PinOverrideModal
        open={overrideOpen}
        reasonText={`Annulation Ticket #${receiptNumber} (${errorType})`}
        error={overrideError}
        onCancel={() => {
          setOverrideOpen(false);
          setOverrideError(null);
        }}
        onConfirm={(pin) => submit(pin)}
      />
    </div>
  );
}
