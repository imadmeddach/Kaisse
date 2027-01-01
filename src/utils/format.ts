export function formatMoney(cents: number, currency = 'DH'): string {
  return `${(cents / 100).toFixed(2)} ${currency}`;
}

export function formatDateTimeFr(isoOrSql: string | null | undefined): string {
  if (!isoOrSql) return '—';
  const d = new Date(isoOrSql.includes('T') ? isoOrSql : isoOrSql.replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return isoOrSql;
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function parseDirhamsToCents(raw: string): number {
  const normalized = raw.replace(',', '.').trim();
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}
