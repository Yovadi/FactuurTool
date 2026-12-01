/** Partition Openstaand invoices into statusboard columns (Te laat · Verstuurd · Concept). */

import { openInvoiceAmount } from './invoiceBalance';

export type OpenstaandBoardStatus = {
  status?: string | null;
  amount?: number | null;
  applied_credit?: number | null;
  paid_amount?: number | null;
  due_date?: string | null;
  invoice_date?: string | null;
};

export type OpenstaandColumnId = 'overdue' | 'sent' | 'draft';

export type OpenstaandColumnMeta = {
  id: OpenstaandColumnId;
  title: string;
  /** Tailwind text color for the column title */
  titleClass: string;
  /** Tailwind chip/badge styles */
  badgeClass: string;
};

export const OPENSTAAND_COLUMNS: OpenstaandColumnMeta[] = [
  {
    id: 'overdue',
    title: 'Te laat',
    titleClass: 'text-red-400',
    badgeClass: 'bg-red-900/40 text-red-300 border border-red-700/40',
  },
  {
    id: 'sent',
    title: 'Verstuurd',
    titleClass: 'text-blue-400',
    badgeClass: 'bg-blue-900/40 text-blue-300 border border-blue-700/40',
  },
  {
    id: 'draft',
    title: 'Concept',
    titleClass: 'text-gold-400',
    badgeClass: 'bg-gold-900/40 text-gold-300 border border-gold-700/40',
  },
];

export function openstaandColumnForStatus(status: string | null | undefined): OpenstaandColumnId | null {
  if (status === 'overdue') return 'overdue';
  if (status === 'sent') return 'sent';
  if (status === 'draft') return 'draft';
  return null;
}

export function partitionOpenstaandBoard<T extends OpenstaandBoardStatus>(invoices: T[]): {
  overdue: T[];
  sent: T[];
  draft: T[];
} {
  const overdue: T[] = [];
  const sent: T[] = [];
  const draft: T[] = [];
  for (const invoice of invoices) {
    const column = openstaandColumnForStatus(invoice.status);
    if (column === 'overdue') overdue.push(invoice);
    else if (column === 'sent') sent.push(invoice);
    else if (column === 'draft') draft.push(invoice);
  }
  return { overdue, sent, draft };
}

/** Open remainder after credits and recorded payments. */
export function openstaandOpenAmount(invoice: OpenstaandBoardStatus): number {
  return openInvoiceAmount(
    Number(invoice.amount) || 0,
    Number(invoice.applied_credit) || 0,
    Number(invoice.paid_amount) || 0,
  );
}

export function sumInvoiceAmounts<T extends OpenstaandBoardStatus>(invoices: T[]): number {
  return invoices.reduce((sum, inv) => sum + openstaandOpenAmount(inv), 0);
}

/** Whole calendar days between two YYYY-MM-DD dates (positive when `from` is before `to`). */
export function calendarDaysBetween(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

/**
 * Age label for a board card.
 * Overdue → days past due_date; sent → days since invoice_date; draft → null.
 */
export function openstaandAgeDays(
  invoice: OpenstaandBoardStatus,
  todayIso: string,
): number | null {
  if (invoice.status === 'overdue' && invoice.due_date) {
    return Math.max(0, calendarDaysBetween(invoice.due_date, todayIso));
  }
  if (invoice.status === 'sent' && invoice.invoice_date) {
    return Math.max(0, calendarDaysBetween(invoice.invoice_date, todayIso));
  }
  return null;
}

export function formatOpenstaandAgeLabel(
  invoice: OpenstaandBoardStatus,
  todayIso: string,
): string {
  if (invoice.status === 'draft') {
    return 'Concept — nog niet verstuurd';
  }
  const days = openstaandAgeDays(invoice, todayIso);
  if (days === null) return '';
  if (days === 0) {
    return invoice.status === 'overdue' ? 'Vandaag vervallen' : 'Vandaag verstuurd';
  }
  return `${days} dagen`;
}
