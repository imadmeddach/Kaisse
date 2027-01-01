import { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { formatMoney, formatDateTimeFr } from '../../utils/format';
import { useAuthStore } from '../../store/useAuthStore';

interface ManagerOrder {
  id: number;
  receipt_number: number;
  order_type: 'sale' | 'refund';
  cashier_name: string;
  payment_method: string;
  total_cents: number;
  created_at: string;
  is_refunded: number;
}

export function ManagerOrdersPage() {
  const currency = useAuthStore((s) => s.settings.currency);
  const [orders, setOrders] = useState<ManagerOrder[]>([]);
  const [date, setDate] = useState('');
  const [method, setMethod] = useState('');

  useEffect(() => {
    const params = new URLSearchParams();
    if (date) params.set('date', date);
    if (method) params.set('paymentMethod', method);
    apiFetch<{ orders: ManagerOrder[] }>(`/orders?${params.toString()}`)
      .then((res) => setOrders(res.orders))
      .catch(() => {});
  }, [date, method]);

  return (
    <div className="space-y-3">
      <h2 className="text-lg font-bold">Tickets &amp; Reçus</h2>

      <div className="grid grid-cols-2 gap-2">
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="h-10 rounded-lg border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] px-3 text-xs"
        />
        <select
          value={method}
          onChange={(e) => setMethod(e.target.value)}
          className="h-10 rounded-lg border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] px-3 text-xs"
        >
          <option value="">Tous paiements</option>
          <option value="cash">Espèces</option>
          <option value="card">Carte</option>
          <option value="mixed">Mixte</option>
        </select>
      </div>

      <div className="space-y-2">
        {orders.map((o) => (
          <div
            key={o.id}
            className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] px-4 py-3 flex items-center justify-between"
          >
            <div>
              <p className="font-num font-bold text-sm">
                Ticket #{o.receipt_number}
                {o.order_type === 'refund' && (
                  <span className="ml-2 text-[10px] px-2 py-0.5 rounded-full bg-red-50 text-red-700">
                    AVOIR
                  </span>
                )}
              </p>
              <p className="text-xs text-[var(--kaiss-ink-muted)]">
                {o.cashier_name} · {formatDateTimeFr(o.created_at)}
              </p>
            </div>
            <div className="text-right">
              <p
                className={`font-num font-extrabold text-sm ${
                  o.order_type === 'refund' ? 'text-red-600' : ''
                }`}
              >
                {formatMoney(o.total_cents, currency)}
              </p>
              <p className="text-[11px] text-[var(--kaiss-ink-muted)]">
                {o.payment_method === 'cash'
                  ? 'Espèces'
                  : o.payment_method === 'card'
                    ? 'Carte'
                    : 'Mixte'}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
