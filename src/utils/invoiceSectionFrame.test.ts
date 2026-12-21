import assert from 'node:assert/strict';
import { invoiceSectionFrameClass } from './invoiceSectionFrame';

const emptyPrimary = invoiceSectionFrameClass(true, 0);
assert.equal(emptyPrimary.includes('flex-1'), false, 'an empty primary list does not grow');
assert.equal(emptyPrimary.includes('flex-shrink-0'), true);
assert.equal(emptyPrimary.includes('max-h-[40%]'), false);
assert.equal(emptyPrimary.includes('max-h-[55%]'), false);

const filledPrimary = invoiceSectionFrameClass(true, 3);
assert.equal(filledPrimary.includes('flex-1'), true, 'a primary list with rows still fills leftover height');
assert.equal(filledPrimary.includes('max-h-[40%]'), false);
assert.equal(filledPrimary.includes('max-h-[55%]'), false);

const emptySecondary = invoiceSectionFrameClass(false, 0);
assert.equal(emptySecondary.includes('flex-1'), false);
assert.equal(emptySecondary.includes('flex-shrink-0'), true);
assert.equal(emptySecondary.includes('max-h-[40%]'), true);
assert.equal(emptySecondary.includes('max-h-[55%]'), false);

const filledSecondary = invoiceSectionFrameClass(false, 8);
assert.equal(filledSecondary.includes('flex-1'), false);
assert.equal(filledSecondary.includes('max-h-[40%]'), true);

const embeddedSecondary = invoiceSectionFrameClass(false, 8, { relaxSecondaryCap: true });
assert.equal(embeddedSecondary.includes('max-h-[40%]'), false, 'embedded Concepten does not use the tight 40% cap');
assert.equal(embeddedSecondary.includes('max-h-[55%]'), true, 'embedded secondary keeps a scrollable height cap');
assert.equal(embeddedSecondary.includes('flex-shrink-0'), true);
assert.equal(embeddedSecondary.includes('overflow-hidden'), true, 'frame clips so the inner table scrolls');

const pageScrollPrimary = invoiceSectionFrameClass(true, 12, { fitContent: true });
assert.equal(pageScrollPrimary.includes('flex-1'), false, 'page-scroll primary list does not fill leftover height');
assert.equal(pageScrollPrimary.includes('overflow-hidden'), false, 'page-scroll frame does not clip rows');
assert.equal(pageScrollPrimary.includes('max-h-[40%]'), false);
assert.equal(pageScrollPrimary.includes('max-h-[55%]'), false);

const pageScrollSecondary = invoiceSectionFrameClass(false, 8, { fitContent: true, relaxSecondaryCap: true });
assert.equal(pageScrollSecondary.includes('max-h-[55%]'), false, 'page-scroll secondary list is not percentage-capped');
assert.equal(pageScrollSecondary.includes('overflow-hidden'), false);
assert.equal(pageScrollSecondary.includes('flex-shrink-0'), false);

console.log('invoiceSectionFrame.test.ts ok');
