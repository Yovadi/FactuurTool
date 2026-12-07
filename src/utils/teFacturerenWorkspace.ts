/** Helpers for Te factureren month workspace tiles + concept strip. */

export type WorkspaceItem = {
  id: string;
  amount: number;
  vatRate: number;
  vatInclusive: boolean;
};

export type DraftStats = {
  count: number;
  amount: number;
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function itemInclVat(item: WorkspaceItem): number {
  if (item.vatInclusive) return round2(item.amount);
  const vat = round2(item.amount * (item.vatRate / 100));
  return round2(item.amount + vat);
}

export function selectionSummary(items: WorkspaceItem[], selectedIds: Set<string>): { count: number; total: number } {
  let count = 0;
  let total = 0;
  for (const item of items) {
    if (!selectedIds.has(item.id)) continue;
    count += 1;
    total = round2(total + itemInclVat(item));
  }
  return { count, total };
}

export function formatSelectionLabel(count: number, total: number): string {
  if (count <= 0) return 'Niets geselecteerd';
  const euro = total.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${count} geselecteerd · \u20AC${euro}`;
}

/** Dutch plural for *factuur nouns (huurfactuur → huurfacturen, not *factuuren). */
export function pluralizeDutchFactuur(singular: string, count: number): string {
  if (count === 1) return singular;
  if (singular.endsWith('factuur')) {
    return `${singular.slice(0, -'factuur'.length)}facturen`;
  }
  return `${singular}en`;
}

export function formatConceptStripLabel(stats: DraftStats): string {
  if (stats.count <= 0) return 'Concepten (0)';
  const euro = stats.amount.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `Concepten (${stats.count}) · \u20AC${euro}`;
}

export function summarizeDraftStats(invoices: Array<{ status?: string | null; amount?: number | string | null }>): DraftStats {
  let count = 0;
  let amount = 0;
  for (const invoice of invoices) {
    if (invoice.status !== 'draft') continue;
    count += 1;
    amount = round2(amount + Number(invoice.amount || 0));
  }
  return { count, amount };
}

/**
 * Avoid publishing empty draft stats while the first load is still in flight,
 * so remounts do not flash "Concepten (0)" over a previously known count.
 * After load completes, empty is a real result and may be published.
 */
export function shouldPublishDraftStats(loading: boolean, invoiceCount: number): boolean {
  if (loading && invoiceCount === 0) return false;
  return true;
}
