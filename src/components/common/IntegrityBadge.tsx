import { ShieldCheck, ShieldAlert } from 'lucide-react';
import { useI18n } from '../../i18n';

interface IntegrityBadgeProps {
  valid: boolean;
  brokenAt?: { type: string; receiptNumber?: number; id?: number } | null;
}

export function IntegrityBadge({ valid, brokenAt }: IntegrityBadgeProps) {
  const { t } = useI18n();
  if (valid) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-700">
        <ShieldCheck className="w-3.5 h-3.5" />
        {t.manager.verified}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 border border-red-300 px-3 py-1 text-xs font-bold text-red-700">
      <ShieldAlert className="w-3.5 h-3.5" />
      {t.manager.tampered}
      {brokenAt?.receiptNumber ? ` (#${brokenAt.receiptNumber})` : ''}
    </span>
  );
}
