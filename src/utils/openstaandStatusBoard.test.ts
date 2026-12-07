import {
  calendarDaysBetween,
  formatOpenstaandAgeLabel,
  openstaandAgeDays,
  openstaandBoardToday,
  openstaandColumnForInvoice,
  openstaandColumnForStatus,
  partitionOpenstaandBoard,
  sumInvoiceAmounts,
} from './openstaandStatusBoard.ts';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const today = '2026-04-10';

{
  assert(openstaandColumnForStatus('overdue') === 'overdue', 'overdue maps');
  assert(openstaandColumnForStatus('sent') === 'sent', 'sent maps');
  assert(openstaandColumnForStatus('draft') === 'draft', 'draft maps');
  assert(openstaandColumnForStatus('paid') === null, 'paid excluded');
  assert(openstaandColumnForStatus('credited') === null, 'credited excluded');
}

{
  assert(openstaandBoardToday(true, '2026-04-10') === '2026-04-10', 'testdatum drives board today');
  assert(
    openstaandBoardToday(true, '2026-04-10T12:00:00') === '2026-04-10',
    'testdatum trims to calendar day',
  );
  const boardToday = openstaandBoardToday(true, '2026-04-10');
  assert(
    openstaandColumnForInvoice({ status: 'sent', due_date: '2026-04-09' }, boardToday) === 'overdue',
    'testdatum past-due sent is Te laat',
  );
  assert(
    openstaandColumnForInvoice({ status: 'sent', due_date: '2026-04-11' }, boardToday) === 'sent',
    'testdatum future-due stays Verstuurd',
  );
}

{
  assert(
    openstaandColumnForInvoice({ status: 'sent', due_date: '2026-04-01' }, today) === 'overdue',
    'past-due sent is Te laat',
  );
  assert(
    openstaandColumnForInvoice({ status: 'sent', due_date: '2026-04-20' }, today) === 'sent',
    'future-due sent stays Verstuurd',
  );
  assert(
    openstaandColumnForInvoice({ status: 'sent' }, today) === 'sent',
    'sent without due_date stays Verstuurd',
  );
}

{
  const invoices = [
    { id: '1', status: 'overdue', amount: 100, due_date: '2026-02-01' },
    { id: '2', status: 'sent', amount: 50, due_date: '2026-04-20' },
    { id: '3', status: 'draft', amount: 25 },
    { id: '4', status: 'sent', amount: 10, due_date: '2026-04-01' },
    { id: '5', status: 'paid', amount: 999 },
  ];
  const board = partitionOpenstaandBoard(invoices, today);
  assert(board.overdue.length === 2 && board.overdue.map((i) => i.id).join(',') === '1,4', 'overdue includes past-due sent');
  assert(board.sent.length === 1 && board.sent[0].id === '2', 'sent column');
  assert(board.draft.length === 1 && board.draft[0].id === '3', 'draft column');
  assert(sumInvoiceAmounts(board.overdue) === 110, 'overdue sum');
  assert(sumInvoiceAmounts(board.sent) === 50, 'sent sum');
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
  assert(
    openstaandAgeDays({ status: 'overdue', due_date: '2026-02-21' }, today) === 48,
    'overdue age',
  );
  assert(
    openstaandAgeDays({ status: 'sent', due_date: '2026-04-20', invoice_date: '2026-04-04' }, today) === 6,
    'sent age',
  );
  assert(
    openstaandAgeDays({ status: 'sent', due_date: '2026-04-01', invoice_date: '2026-03-20' }, today) === 9,
    'past-due sent uses due_date age',
  );
  assert(openstaandAgeDays({ status: 'draft', due_date: '2026-01-01' }, today) === null, 'draft age null');
  assert(
    formatOpenstaandAgeLabel({ status: 'overdue', due_date: '2026-02-21' }, today) === '48 dagen',
    'overdue label',
  );
  assert(
    formatOpenstaandAgeLabel({ status: 'sent', due_date: '2026-04-01' }, today) === '9 dagen',
    'past-due sent age label',
  );
  assert(
    formatOpenstaandAgeLabel({ status: 'draft' }, today).includes('Concept'),
    'draft label',
  );
}

console.log('openstaandStatusBoard.test.ts ok');
