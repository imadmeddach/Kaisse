export interface ZReportSummary {
  storeName: string;
  currency: string;
  shiftId: number;
  businessDate: string;
  shiftNumber: number;
  openedBy: string;
  closedBy: string;
  openingCashCents: number;
  cashSalesCents: number;
  cardSalesCents: number;
  refundsCashCents: number;
  cashInCents: number;
  cashOutCents: number;
  expectedCashCents: number;
  countedCashCents: number;
  differenceCents: number;
  orderCount: number;
  closingNote?: string | null;
  recordHash: string;
}

function fmtMoney(cents: number, currency: string): string {
  return `${(cents / 100).toFixed(2)} ${currency}`;
}

export async function sendTelegramZReport(
  botToken: string | null | undefined,
  chatId: string | null | undefined,
  report: ZReportSummary,
  snapshotPayload?: Record<string, unknown>,
): Promise<{ sent: boolean; error?: string }> {
  if (!botToken || !chatId) {
    return { sent: false, error: 'Telegram non configuré' };
  }

  const diffSign = report.differenceCents > 0 ? '+' : '';
  const text = [
    `📊 *CLÔTURAGE KAISS — ${report.storeName}*`,
    `📅 Date : ${report.businessDate} | Shift #${report.shiftNumber}`,
    `👤 Ouvert par : ${report.openedBy} | Clôturé par : ${report.closedBy}`,
    `───────────────`,
    `🧾 Tickets : ${report.orderCount}`,
    `💵 Fond de caisse : ${fmtMoney(report.openingCashCents, report.currency)}`,
    `💰 Ventes Espèces : ${fmtMoney(report.cashSalesCents, report.currency)}`,
    `💳 Ventes Carte : ${fmtMoney(report.cardSalesCents, report.currency)}`,
    `➕ Entrées caisse : ${fmtMoney(report.cashInCents, report.currency)}`,
    `➖ Sorties caisse : ${fmtMoney(report.cashOutCents, report.currency)}`,
    `↩️ Remb. Espèces : ${fmtMoney(report.refundsCashCents, report.currency)}`,
    `───────────────`,
    `🧮 Attendu : *${fmtMoney(report.expectedCashCents, report.currency)}*`,
    `📥 Compté : *${fmtMoney(report.countedCashCents, report.currency)}*`,
    `⚖️ Écart : *${diffSign}${fmtMoney(report.differenceCents, report.currency)}*`,
    report.closingNote ? `📝 Note : ${report.closingNote}` : null,
    `🔐 Hash : \`${report.recordHash.slice(0, 16)}...\``,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const msgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'Markdown',
      }),
    });
    if (!msgRes.ok) {
      const errBody = await msgRes.text();
      return { sent: false, error: `Telegram HTTP ${msgRes.status}: ${errBody}` };
    }

    if (snapshotPayload) {
      const form = new FormData();
      form.append('chat_id', chatId);
      const blob = new Blob([JSON.stringify(snapshotPayload, null, 2)], {
        type: 'application/json',
      });
      form.append(
        'document',
        blob,
        `kaiss-zreport-${report.businessDate}-shift${report.shiftNumber}.json`,
      );
      await fetch(`https://api.telegram.org/bot${botToken}/sendDocument`, {
        method: 'POST',
        body: form,
      });
    }

    return { sent: true };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : String(err) };
  }
}
