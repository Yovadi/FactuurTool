/** Split loaded invoices into concept (draft) vs open receivable lists. */

export type InvoiceListStatus = {
  status?: string | null;
};

/**
 * Concept / draft invoices. Borgfacturen are created as draft, so they only
 * appear once this partition is shown (Openstaand and Te factureren).
 */
export function isDraftInvoice(invoice: InvoiceListStatus): boolean {
  return invoice.status === 'draft';
}

/**
 * Sent or overdue (and any other unpaid non-draft) invoices.
 * Excludes paid, credited, and draft.
 */
export function isOpenReceivableInvoice(invoice: InvoiceListStatus): boolean {
  const status = invoice.status || '';
  return status !== 'paid' && status !== 'draft' && status !== 'credited';
}

export function partitionInvoiceLists<T extends InvoiceListStatus>(invoices: T[]): {
  drafts: T[];
  open: T[];
} {
  const drafts: T[] = [];
  const open: T[] = [];
  for (const invoice of invoices) {
    if (isDraftInvoice(invoice)) drafts.push(invoice);
    else if (isOpenReceivableInvoice(invoice)) open.push(invoice);
  }
  return { drafts, open };
}
