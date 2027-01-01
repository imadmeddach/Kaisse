import { Delete } from 'lucide-react';

interface NumpadProps {
  value: string;
  onChange: (val: string) => void;
  allowDecimal?: boolean;
  maxLength?: number;
  onSubmit?: () => void;
}

export function Numpad({
  value,
  onChange,
  allowDecimal = false,
  maxLength = 12,
  onSubmit,
}: NumpadProps) {
  const press = (ch: string) => {
    if (value.length >= maxLength) return;
    if (ch === '.' && (!allowDecimal || value.includes('.'))) return;
    onChange(value + ch);
  };

  const backspace = () => onChange(value.slice(0, -1));
  const clear = () => onChange('');

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', allowDecimal ? '.' : 'C', '0', '⌫'];

  return (
    <div className="grid grid-cols-3 gap-2 select-none">
      {keys.map((k) => (
        <button
          key={k}
          type="button"
          onClick={() => {
            if (k === 'C') clear();
            else if (k === '⌫') backspace();
            else press(k);
          }}
          className="h-14 min-w-[56px] rounded-lg border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] text-lg font-bold font-num text-[var(--kaiss-ink)] hover:bg-slate-100 active:scale-[0.97] transition flex items-center justify-center cursor-pointer"
        >
          {k === '⌫' ? <Delete className="w-5 h-5" /> : k}
        </button>
      ))}
      {onSubmit && (
        <button
          type="button"
          onClick={onSubmit}
          className="col-span-3 h-12 mt-1 rounded-lg bg-[var(--kaiss-primary)] hover:bg-[var(--kaiss-primary-hover)] text-white font-bold text-base active:scale-[0.99] transition cursor-pointer"
        >
          Valider
        </button>
      )}
    </div>
  );
}
