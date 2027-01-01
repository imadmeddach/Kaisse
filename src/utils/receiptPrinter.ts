import { formatMoney, formatDateTimeFr } from './format';

export interface PrintableOrder {
  receipt_number: number;
  order_type: 'sale' | 'refund';
  created_at: string;
  cashier_name?: string;
  customer_name?: string | null;
  subtotal_cents: number;
  discount_cents: number;
  total_cents: number;
  cash_paid_cents: number;
  card_paid_cents: number;
  change_cents: number;
  payment_method: 'cash' | 'card' | 'mixed';
  reprint_count: number;
  record_hash: string;
}

export interface PrintableOrderItem {
  product_name_snapshot: string;
  unit_price_cents: number;
  quantity: number;
  line_total_cents: number;
  note?: string | null;
}

export function buildReceiptHtml(params: {
  storeName: string;
  currency: string;
  receiptFooter?: string | null;
  order: PrintableOrder;
  items: PrintableOrderItem[];
  isReprint?: boolean;
}): string {
  const { storeName, currency, receiptFooter, order, items, isReprint } = params;
  const duplicataBanner =
    isReprint || order.reprint_count > 0
      ? `<div class="dup">*** DUPLICATA #${Math.max(1, order.reprint_count)} ***</div>`
      : '';
  const refundBanner =
    order.order_type === 'refund'
      ? `<div class="dup">*** REMBOURSEMENT / AVOIR ***</div>`
      : '';

  const rows = items
    .map(
      (it) => `
      <tr>
        <td>${it.quantity}x ${it.product_name_snapshot}${it.note ? `<div class="note">${it.note}</div>` : ''}</td>
        <td class="num">${formatMoney(it.line_total_cents, currency)}</td>
      </tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<title>Ticket #${order.receipt_number}</title>
<style>
  @page { margin: 4mm; size: 80mm auto; }
  body { font-family: 'Courier New', monospace; font-size: 12px; width: 72mm; margin: 0 auto; color: #000; }
  .center { text-align: center; }
  .bold { font-weight: bold; }
  .dup { text-align: center; font-weight: bold; border: 1px dashed #000; padding: 4px; margin: 6px 0; }
  .hr { border-top: 1px dashed #000; margin: 6px 0; }
  table { width: 100%; border-collapse: collapse; }
  td { vertical-align: top; padding: 2px 0; }
  .num { text-align: right; white-space: nowrap; }
  .note { font-size: 10px; color: #333; }
  .total { font-size: 15px; font-weight: bold; }
  .hash { font-size: 9px; word-break: break-all; margin-top: 6px; }
</style>
</head>
<body>
  <div class="center bold" style="font-size:16px">${storeName}</div>
  <div class="center">Ticket N° ${order.receipt_number}</div>
  <div class="center">${formatDateTimeFr(order.created_at)}</div>
  ${order.cashier_name ? `<div class="center">Caissier : ${order.cashier_name}</div>` : ''}
  ${order.customer_name ? `<div class="center">Client : ${order.customer_name}</div>` : ''}
  ${duplicataBanner}
  ${refundBanner}
  <div class="hr"></div>
  <table>${rows}</table>
  <div class="hr"></div>
  <table>
    <tr><td>Sous-total</td><td class="num">${formatMoney(order.subtotal_cents, currency)}</td></tr>
    ${order.discount_cents !== 0 ? `<tr><td>Remise</td><td class="num">-${formatMoney(Math.abs(order.discount_cents), currency)}</td></tr>` : ''}
    <tr class="total"><td>TOTAL</td><td class="num">${formatMoney(order.total_cents, currency)}</td></tr>
  </table>
  <div class="hr"></div>
  <table>
    ${order.cash_paid_cents !== 0 ? `<tr><td>Espèces</td><td class="num">${formatMoney(order.cash_paid_cents, currency)}</td></tr>` : ''}
    ${order.card_paid_cents !== 0 ? `<tr><td>Carte</td><td class="num">${formatMoney(order.card_paid_cents, currency)}</td></tr>` : ''}
    ${order.change_cents > 0 ? `<tr><td>Rendu monnaie</td><td class="num">${formatMoney(order.change_cents, currency)}</td></tr>` : ''}
  </table>
  <div class="hr"></div>
  ${receiptFooter ? `<div class="center">${receiptFooter}</div>` : ''}
  <div class="center hash">SHA256: ${order.record_hash.slice(0, 24)}...</div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`;
}

export function printReceiptWindow(html: string): void {
  const win = window.open('', '_blank', 'width=380,height=640');
  if (!win) return;
  win.document.open();
  win.document.write(html);
  win.document.close();
}
