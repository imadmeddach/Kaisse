import { useEffect, useState } from 'react';
import { Printer, RotateCcw, Search } from 'lucide-react';
import { apiFetch, ApiError } from '../../api/client';
import { formatMoney, formatDateTimeFr } from '../../utils/format';
import { buildReceiptHtml, printReceiptWindow, type PrintableOrder, type PrintableOrderItem } from '../../utils/receiptPrinter';
import { PinOverrideModal } from '../../components/common/PinOverrideModal';
import { useI18n } from '../../i18n';
import { useAuthStore } from '../../store/useAuthStore';

interface OrderRow extends PrintableOrder {
  id: number;
  is_refunded: number;
}

export function ShiftOrdersView({ onRefunded }: { onRefunded: () => void }) {
  const { t } = useI18n();
  const settings = useAuthStore((s) => s.settings);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [searchReceipt, setSearchReceipt] = useState('');
  const [refundTarget, setRefundTarget] = useState<OrderRow | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadOrders = async () => {
    const q = searchReceipt.trim() ? `?receiptNumber=${encodeURIComponent(searchReceipt.trim())}` : '';
    const res = await apiFetch<{ orders: OrderRow[] }>(`/orders${q}`);
    setOrders(res.orders);
  };

  useEffect(() => {
    loadOrders().catch(() => {});
  }, [searchReceipt]);

  const handleReprint = async (order: OrderRow) => {
    const rep = await apiFetch<{ reprintCount: number }>(`/orders/${order.id}/reprint`, {
      method: 'POST',
    });
    const detail = await apiFetch<{ order: PrintableOrder; items: PrintableOrderItem[] }>(
      `/orders/${order.id}`,
    );
    const html = buildReceiptHtml({
      storeName: settings.store_name,
      currency: settings.currency,
      receiptFooter: settings.receipt_footer,
      order: { ...detail.order, reprint_count: rep.reprintCount },
      items: detail.items,
      isReprint: true,
    });
    printReceiptWindow(html);
    loadOrders();
  };

  const submitRefund = async (overridePin?: string) => {
    if (!refundTarget) return;
    setError(null);
    try {
      await apiFetch(`/orders/${refundTarget.id}/refund`, {
        method: 'POST',
        body: JSON.stringify({
          reason: refundReason.trim() || 'Annulation ticket',
          overridePin,
        }),
      });
      setRefundTarget(null);
      setRefundReason('');
      setOverrideOpen(false);
      setOverrideError(null);
      loadOrders();
      onRefunded();
    } catch (err) {
      if (err instanceof ApiError && err.requiresOverride) {
        setOverrideOpen(true);
        if (overridePin) setOverrideError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Erreur');
      }
    }
  };

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-xs">
          <Search className="w-4 h-4 text-[var(--kaiss-subtle)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchReceipt}
            onChange={(e) => setSearchReceipt(e.target.value)}
            placeholder={t.orders.searchReceipt}
            className="w-full h-11 pl-9 pr-3 rounded-lg border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] text-sm font-num"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-[var(--kaiss-canvas)] border-b border-[var(--kaiss-border)] text-xs text-[var(--kaiss-ink-muted)]">
            <tr>
              <th className="text-left px-4 py-3">Ticket</th>
              <th className="text-left px-4 py-3">Heure</th>
              <th className="text-left px-4 py-3">Paiement</th>
              <th className="text-right px-4 py-3">Total</th>
              <th className="text-right px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--kaiss-border)]">
            {orders.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-[var(--kaiss-ink-muted)]">
                  Aucun ticket sur ce shift.
                </td>
              </tr>
            ) : (
              orders.map((o) => (
                <tr key={o.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-num font-bold">
                    #{o.receipt_number}
                    {o.order_type === 'refund' && (
                      <span className="ml-2 px-2 py-0.5 rounded-full bg-red-50 text-red-700 text-[10px]">
                        AVOIR
                      </span>
                    )}
                    {o.is_refunded === 1 && (
                      <span className="ml-2 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[10px]">
                        {t.orders.refunded}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-[var(--kaiss-ink-muted)]">
                    {formatDateTimeFr(o.created_at)}
                  </td>
                  <td className="px-4 py-3 text-xs capitalize">
                    {o.payment_method === 'cash'
                      ? 'Espèces'
                      : o.payment_method === 'card'
                        ? 'Carte'
                        : 'Mixte'}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-num font-bold ${
                      o.order_type === 'refund' ? 'text-red-600' : ''
                    }`}
                  >
                    {formatMoney(o.total_cents, settings.currency)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleReprint(o)}
                        className="h-9 px-3 rounded-lg border border-[var(--kaiss-border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        {t.orders.reprint}
                      </button>
                      {o.order_type === 'sale' && o.is_refunded === 0 && (
                        <button
                          type="button"
                          onClick={() => setRefundTarget(o)}
                          className="h-9 px-3 rounded-lg border border-red-200 text-red-700 bg-red-50 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-red-100 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          {t.orders.refund}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {refundTarget && !overrideOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-5 shadow-lg space-y-4">
            <h3 className="text-base font-bold">
              Rembourser Ticket #{refundTarget.receipt_number}
            </h3>
            <div>
              <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
                {t.orders.refundReason}
              </label>
              <input
                type="text"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Ex: Erreur de saisie / Client annulé"
                className="w-full h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="h-11 rounded-lg border border-[var(--kaiss-border)] font-semibold text-sm cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => submitRefund()}
                className="h-11 rounded-lg bg-red-600 text-white font-bold text-sm cursor-pointer"
              >
                Confirmer
              </button>
            </div>
          </div>
        </div>
      )}

      <PinOverrideModal
        open={overrideOpen}
        reasonText={`Remboursement Ticket #${refundTarget?.receipt_number ?? ''}`}
        error={overrideError}
        onCancel={() => {
          setOverrideOpen(false);
          setOverrideError(null);
        }}
        onConfirm={(pin) => submitRefund(pin)}
      />
    </div>
  );
}
