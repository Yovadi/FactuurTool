/** Filter helpers for Borg overview summary tiles. */

export type DepositFilter = 'open' | 'concept' | 'paid';

export type DepositFilterRow = {
  open: number;
  paid: number;
  agreed: number;
  canCreate: boolean;
  invoiceStatus: string | null;
};

/**
 * Mutually exclusive row buckets for Borg summary filters.
 * - open: needs action or receivable (create invoice / sent unpaid)
 * - concept: draft borgfactuur awaiting send
 * - paid: fully settled
 */
export function classifyDepositRow(row: DepositFilterRow): DepositFilter {
  if (row.invoiceStatus === 'draft') return 'concept';
  if (row.agreed > 0 && row.paid >= row.agreed) return 'paid';
  if (row.invoiceStatus === 'paid') return 'paid';
  return 'open';
}

export function matchesDepositFilter(row: DepositFilterRow, filter: DepositFilter): boolean {
  return classifyDepositRow(row) === filter;
}

/** "Borgfactuur maken" only in the action-needed (open) filter view. */
export function showDepositCreateAction(filter: DepositFilter): boolean {
  return filter === 'open';
}

export function depositBucketAmount(row: DepositFilterRow, bucket: DepositFilter): number {
  switch (bucket) {
    case 'open':
      return row.canCreate ? row.agreed : row.open;
    case 'concept':
      return row.open > 0 ? row.open : Math.max(0, row.agreed - row.paid);
    case 'paid':
      return row.paid;
  }
}

export function summarizeDepositBuckets<T extends DepositFilterRow>(rows: T[]): Record<DepositFilter, { count: number; amount: number }> {
  const summary: Record<DepositFilter, { count: number; amount: number }> = {
    open: { count: 0, amount: 0 },
    concept: { count: 0, amount: 0 },
    paid: { count: 0, amount: 0 },
  };
  for (const row of rows) {
    const bucket = classifyDepositRow(row);
    summary[bucket].count += 1;
    summary[bucket].amount = Math.round((summary[bucket].amount + depositBucketAmount(row, bucket)) * 100) / 100;
  }
  return summary;
}
