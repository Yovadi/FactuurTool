import {
  classifyDepositRow,
  depositBucketAmount,
  matchesDepositFilter,
  showDepositCreateAction,
  summarizeDepositBuckets,
  type DepositFilterRow,
} from './depositRowFilter';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const needsCreate: DepositFilterRow = {
  open: 1500,
  paid: 0,
  agreed: 1500,
  canCreate: true,
  invoiceStatus: null,
};

const draftConcept: DepositFilterRow = {
  open: 1500,
  paid: 0,
  agreed: 1500,
  canCreate: false,
  invoiceStatus: 'draft',
};

const sentOpen: DepositFilterRow = {
  open: 800,
  paid: 0,
  agreed: 800,
  canCreate: false,
  invoiceStatus: 'sent',
};

const fullyPaid: DepositFilterRow = {
  open: 0,
  paid: 1200,
  agreed: 1200,
  canCreate: false,
  invoiceStatus: 'paid',
};

assert(classifyDepositRow(needsCreate) === 'open', 'unbilled deposit is open/action');
assert(classifyDepositRow(draftConcept) === 'concept', 'draft invoice is concept');
assert(classifyDepositRow(sentOpen) === 'open', 'sent unpaid is open');
assert(classifyDepositRow(fullyPaid) === 'paid', 'fully paid is paid');

assert(matchesDepositFilter(needsCreate, 'open'), 'open filter keeps action rows');
assert(!matchesDepositFilter(fullyPaid, 'open'), 'open filter drops paid rows');
assert(matchesDepositFilter(draftConcept, 'concept'), 'concept filter keeps drafts');
assert(!matchesDepositFilter(needsCreate, 'concept'), 'concept filter drops unbilled');
assert(matchesDepositFilter(fullyPaid, 'paid'), 'paid filter keeps settled');
assert(!matchesDepositFilter(sentOpen, 'paid'), 'paid filter drops open');

assert(showDepositCreateAction('open'), 'create action only on open filter');
assert(!showDepositCreateAction('concept'), 'no create on concept filter');
assert(!showDepositCreateAction('paid'), 'no create on paid filter');

assert(depositBucketAmount(needsCreate, 'open') === 1500, 'open amount uses agreed when canCreate');
assert(depositBucketAmount(sentOpen, 'open') === 800, 'open amount uses open balance');

const buckets = summarizeDepositBuckets([needsCreate, draftConcept, sentOpen, fullyPaid]);
assert(buckets.open.count === 2 && buckets.open.amount === 2300, `open bucket ${buckets.open.count}/${buckets.open.amount}`);
assert(buckets.concept.count === 1 && buckets.concept.amount === 1500, `concept bucket ${buckets.concept.count}/${buckets.concept.amount}`);
assert(buckets.paid.count === 1 && buckets.paid.amount === 1200, `paid bucket ${buckets.paid.count}/${buckets.paid.amount}`);

console.log('depositRowFilter.test.ts: all assertions passed');
