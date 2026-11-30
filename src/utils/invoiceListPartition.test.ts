import assert from 'node:assert/strict';
import {
  isDraftInvoice,
  isOpenReceivableInvoice,
  partitionInvoiceLists,
} from './invoiceListPartition';

assert.equal(isDraftInvoice({ status: 'draft' }), true);
assert.equal(isDraftInvoice({ status: 'sent' }), false);
assert.equal(isOpenReceivableInvoice({ status: 'sent' }), true);
assert.equal(isOpenReceivableInvoice({ status: 'overdue' }), true);
assert.equal(isOpenReceivableInvoice({ status: 'draft' }), false, 'draft borg must not count as open-only');
assert.equal(isOpenReceivableInvoice({ status: 'paid' }), false);
assert.equal(isOpenReceivableInvoice({ status: 'credited' }), false);

const { drafts, open } = partitionInvoiceLists([
  { status: 'draft', id: 'borg-draft' },
  { status: 'sent', id: 'borg-sent' },
  { status: 'overdue', id: 'huur-overdue' },
  { status: 'paid', id: 'paid' },
  { status: 'credited', id: 'credited' },
]);

assert.deepEqual(drafts.map((row) => row.id), ['borg-draft']);
assert.deepEqual(open.map((row) => row.id), ['borg-sent', 'huur-overdue']);

console.log('invoiceListPartition.test.ts ok');
