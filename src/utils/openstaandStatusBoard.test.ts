import {
  calendarDaysBetween,
  formatOpenstaandAgeLabel,
  openstaandAgeDays,
  openstaandColumnForStatus,
  partitionOpenstaandBoard,
  sumInvoiceAmounts,
} from './openstaandStatusBoard.ts';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

{
  assert(openstaandColumnForStatus('overdue') === 'overdue', 'overdue maps');
  assert(openstaandColumnForStatus('sent') === 'sent', 'sent maps');
  assert(openstaandColumnForStatus('draft') === 'draft', 'draft maps');
  assert(openstaandColumnForStatus('paid') === null, 'paid excluded');
  assert(openstaandColumnForStatus('credited') === null, 'credited excluded');
}

{
  const invoices = [
    { id: '1', status: 'overdue', amount: 100 },
    { id: '2', status: 'sent', amount: 50 },
    { id: '3', status: 'draft', amount: 25 },
    { id: '4', status: 'sent', amount: 10 },
    { id: '5', status: 'paid', amount: 999 },
  ];
  const board = partitionOpenstaandBoard(invoices);
  assert(board.overdue.length === 1 && board.overdue[0].id === '1', 'overdue column');
  assert(board.sent.length === 2, 'sent column');
  assert(board.draft.length === 1 && board.draft[0].id === '3', 'draft column');
  assert(sumInvoiceAmounts(board.overdue) === 100, 'overdue sum');
  assert(sumInvoiceAmounts(board.sent) === 60, 'sent sum');
  assert(sumInvoiceAmounts(board.draft) === 25, 'draft sum');
}

{
  const partial = [
    { id: 'p1', status: 'overdue', amount: 1000, applied_credit: 200, paid_amount: 100 },
    { id: 'p2', status: 'sent', amount: 500, applied_credit: 0, paid_amount: 0 },
  ];
  assert(sumInvoiceAmounts(partial) === 1200, 'sums open remainder after credit/paid');
}

{
  assert(calendarDaysBetween('2026-04-01', '2026-04-01') === 0, 'same day');
  assert(calendarDaysBetween('2026-04-01', '2026-04-11') === 10, 'ten days');
  assert(calendarDaysBetween('2026-03-28', '2026-04-02') === 5, 'cross month');
}

{
  const today = '2026-04-10';
  assert(
    openstaandAgeDays({ status: 'overdue', due_date: '2026-02-21' }, today) === 48,
    'overdue age',
  );
  assert(
    openstaandAgeDays({ status: 'sent', invoice_date: '2026-04-04' }, today) === 6,
    'sent age',
  );
  assert(openstaandAgeDays({ status: 'draft', due_date: '2026-01-01' }, today) === null, 'draft age null');
  assert(
    formatOpenstaandAgeLabel({ status: 'overdue', due_date: '2026-02-21' }, today) === '48 dagen',
    'overdue label',
  );
  assert(
    formatOpenstaandAgeLabel({ status: 'draft' }, today).includes('Concept'),
    'draft label',
  );
}

console.log('openstaandStatusBoard.test.ts ok');
