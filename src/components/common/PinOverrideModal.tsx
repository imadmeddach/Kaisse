import { useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import { Numpad } from './Numpad';
import { useI18n } from '../../i18n';

interface PinOverrideModalProps {
  open: boolean;
  reasonText: string;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (pin: string) => void;
}

export function PinOverrideModal({
  open,
  reasonText,
  error,
  onCancel,
  onConfirm,
}: PinOverrideModalProps) {
  const { t } = useI18n();
  const [pin, setPin] = useState('');

  if (!open) return null;

  const handleConfirm = () => {
    if (pin.length < 4) return;
    onConfirm(pin);
    setPin('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-sm rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-5 shadow-lg">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-lg bg-[var(--kaiss-accent)] text-white flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-[var(--kaiss-ink)]">{t.override.title}</h3>
              <p className="text-xs text-[var(--kaiss-ink-muted)]">{reasonText}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setPin('');
              onCancel();
            }}
            className="p-1.5 rounded-lg text-[var(--kaiss-ink-muted)] hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs text-[var(--kaiss-ink-muted)] mb-3">{t.override.subtitle}</p>

        <div className="flex justify-center gap-2.5 my-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className={`w-3.5 h-3.5 rounded-full border ${
                i < pin.length
                  ? 'bg-[var(--kaiss-ink)] border-[var(--kaiss-ink)]'
                  : 'border-[var(--kaiss-border)]'
              }`}
            />
          ))}
        </div>

        {error && (
          <div className="mb-3 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        <Numpad value={pin} onChange={setPin} maxLength={6} />

        <div className="grid grid-cols-2 gap-2 mt-3">
          <button
            type="button"
            onClick={() => {
              setPin('');
              onCancel();
            }}
            className="h-12 rounded-lg border border-[var(--kaiss-border)] font-semibold text-sm text-[var(--kaiss-ink)] hover:bg-slate-50 cursor-pointer"
          >
            {t.override.cancel}
          </button>
          <button
            type="button"
            disabled={pin.length < 4}
            onClick={handleConfirm}
            className="h-12 rounded-lg bg-[var(--kaiss-primary)] hover:bg-[var(--kaiss-primary-hover)] disabled:opacity-40 text-white font-bold text-sm cursor-pointer"
          >
            {t.override.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}
