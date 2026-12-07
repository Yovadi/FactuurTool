import {
  formatConceptStripLabel,
  formatSelectionLabel,
  itemInclVat,
  pluralizeDutchFactuur,
  selectionSummary,
  shouldPublishDraftStats,
  summarizeDraftStats,
} from './teFacturerenWorkspace';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const huur = { id: 'huur_1', amount: 1000, vatRate: 21, vatInclusive: false };
const booking = { id: 'book_1', amount: 100, vatRate: 21, vatInclusive: false };
const incl = { id: 'huur_2', amount: 1210, vatRate: 21, vatInclusive: true };

assert(itemInclVat(huur) === 1210, `excl VAT rolls up, got ${itemInclVat(huur)}`);
assert(itemInclVat(incl) === 1210, 'inclusive amount stays as-is');

const selected = new Set(['huur_1', 'book_1']);
const summary = selectionSummary([huur, booking, incl], selected);
assert(summary.count === 2, `selected count ${summary.count}`);
assert(summary.total === 1331, `selected total ${summary.total}`);

assert(formatSelectionLabel(0, 0) === 'Niets geselecteerd', 'empty selection label');
assert(
  formatSelectionLabel(2, 1331) === '2 geselecteerd · \u20AC1.331,00',
  `selection label got ${formatSelectionLabel(2, 1331)}`,
);

assert(pluralizeDutchFactuur('boekingfactuur', 1) === 'boekingfactuur', 'singular boeking');
assert(pluralizeDutchFactuur('boekingfactuur', 3) === 'boekingfacturen', 'plural boeking not *factuuren');
assert(pluralizeDutchFactuur('huurfactuur', 2) === 'huurfacturen', 'plural huur');

assert(formatConceptStripLabel({ count: 0, amount: 0 }) === 'Concepten (0)', 'empty concepts');
assert(
  formatConceptStripLabel({ count: 6, amount: 4820 }) === 'Concepten (6) · \u20AC4.820,00',
  `concept strip got ${formatConceptStripLabel({ count: 6, amount: 4820 })}`,
);

const drafts = summarizeDraftStats([
  { status: 'draft', amount: 100 },
  { status: 'sent', amount: 50 },
  { status: 'draft', amount: '25.5' },
]);
assert(drafts.count === 2 && drafts.amount === 125.5, `draft stats ${drafts.count}/${drafts.amount}`);

assert(!shouldPublishDraftStats(true, 0), 'skip empty publish while loading');
assert(shouldPublishDraftStats(false, 0), 'publish real empty after load');
assert(shouldPublishDraftStats(true, 3), 'publish while loading if rows already present');
assert(shouldPublishDraftStats(false, 3), 'publish after load with rows');

console.log('teFacturerenWorkspace.test.ts: all assertions passed');
