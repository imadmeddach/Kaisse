import { useEffect, useState } from 'react';
import { Save, Send } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { useAuthStore, type StorePublicSettings } from '../../store/useAuthStore';
import { useI18n } from '../../i18n';

interface FullSettings extends StorePublicSettings {
  telegram_bot_token: string | null;
  telegram_chat_id: string | null;
}

export function ManagerSettingsPage() {
  const { t } = useI18n();
  const setPublicSettings = useAuthStore((s) => s.setSettings);
  const [form, setForm] = useState<FullSettings | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ settings: FullSettings }>('/settings')
      .then((res) => setForm(res.settings))
      .catch(() => {});
  }, []);

  if (!form) return <p className="text-sm text-[var(--kaiss-ink-muted)]">Chargement...</p>;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus(null);
    const res = await apiFetch<{ settings: FullSettings }>('/settings', {
      method: 'PUT',
      body: JSON.stringify({
        storeName: form.store_name,
        currency: form.currency,
        maxShiftsPerDay: Number(form.max_shifts_per_day),
        blindClosing: Number(form.blind_closing),
        maxCashDiffCents: Number(form.max_cash_diff_cents),
        directCheckout: Number(form.direct_checkout),
        cashierCanAddCharges: Number(form.cashier_can_add_charges),
        receiptFooter: form.receipt_footer,
        telegramBotToken: form.telegram_bot_token,
        telegramChatId: form.telegram_chat_id,
      }),
    });
    setForm(res.settings);
    setPublicSettings(res.settings);
    setStatus('Paramètres enregistrés.');
  };

  const triggerBackup = async () => {
    setStatus(null);
    const res = await apiFetch<{ telegram: { sent: boolean; error?: string } }>('/backup/now', {
      method: 'POST',
    });
    setStatus(
      res.telegram.sent
        ? 'Sauvegarde envoyée sur Telegram !'
        : `Échec Telegram : ${res.telegram.error ?? 'non configuré'}`,
    );
  };

  return (
    <form onSubmit={save} className="space-y-4">
      <h2 className="text-lg font-bold">Paramètres du Magasin</h2>

      <div className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-4 space-y-3">
        <div>
          <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
            Nom de l’établissement
          </label>
          <input
            type="text"
            value={form.store_name}
            onChange={(e) => setForm({ ...form, store_name: e.target.value })}
            className="w-full h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
              Shifts max / jour (0 = illimité)
            </label>
            <input
              type="number"
              min="0"
              value={form.max_shifts_per_day}
              onChange={(e) => setForm({ ...form, max_shifts_per_day: Number(e.target.value) })}
              className="w-full h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm font-num"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
              Seuil écart PIN (centimes)
            </label>
            <input
              type="number"
              min="0"
              value={form.max_cash_diff_cents}
              onChange={(e) => setForm({ ...form, max_cash_diff_cents: Number(e.target.value) })}
              className="w-full h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm font-num"
            />
          </div>
        </div>

        <label className="flex items-center gap-2.5 text-sm font-medium pt-1">
          <input
            type="checkbox"
            checked={form.blind_closing === 1}
            onChange={(e) => setForm({ ...form, blind_closing: e.target.checked ? 1 : 0 })}
            className="w-4 h-4"
          />
          Clôturage en mode aveugle (masquer l’attendu avant comptage)
        </label>

        <label className="flex items-center gap-2.5 text-sm font-medium pt-1">
          <input
            type="checkbox"
            checked={form.direct_checkout === 1}
            onChange={(e) => setForm({ ...form, direct_checkout: e.target.checked ? 1 : 0 })}
            className="w-4 h-4"
          />
          Encaissement direct (valider le ticket immédiatement sans écran Espèces / Carte)
        </label>

        <label className="flex items-center gap-2.5 text-sm font-medium pt-1">
          <input
            type="checkbox"
            checked={form.cashier_can_add_charges === 1}
            onChange={(e) => setForm({ ...form, cashier_can_add_charges: e.target.checked ? 1 : 0 })}
            className="w-4 h-4"
          />
          Autoriser les caissiers à saisir les charges (Gaz, Électricité…)
        </label>

        <div>
          <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
            Pied de ticket
          </label>
          <input
            type="text"
            value={form.receipt_footer ?? ''}
            onChange={(e) => setForm({ ...form, receipt_footer: e.target.value })}
            className="w-full h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm"
          />
        </div>
      </div>

      <div className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-4 space-y-3">
        <h3 className="text-sm font-bold">Sauvegarde Telegram (Hors-PC)</h3>
        <div>
          <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
            Bot Token
          </label>
          <input
            type="text"
            value={form.telegram_bot_token ?? ''}
            onChange={(e) => setForm({ ...form, telegram_bot_token: e.target.value })}
            placeholder="123456:ABC-DEF..."
            className="w-full h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-xs font-num"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
            Chat ID
          </label>
          <input
            type="text"
            value={form.telegram_chat_id ?? ''}
            onChange={(e) => setForm({ ...form, telegram_chat_id: e.target.value })}
            placeholder="-100..."
            className="w-full h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-xs font-num"
          />
        </div>
      </div>

      {status && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800">
          {status}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="submit"
          className="h-12 rounded-lg bg-[var(--kaiss-primary)] text-white font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Save className="w-4 h-4" />
          Enregistrer
        </button>
        <button
          type="button"
          onClick={triggerBackup}
          className="h-12 rounded-lg border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Send className="w-4 h-4" />
          {t.manager.backupNow}
        </button>
      </div>
    </form>
  );
}
