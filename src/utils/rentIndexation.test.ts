import assert from 'node:assert/strict';
import { openInvoiceAmount } from './invoiceBalance';
import { effectiveIndexationSpace, pendingIndexation } from './rentIndexation';
import { billedCatalogRent } from './zeroVatPrice';

const preview = pendingIndexation(
  [
    {
      id: 'lease-1',
      tenantName: 'TrackLab',
      last_indexation_at: null,
      spaces: [{ id: 'a', monthly_rent: 1000, price_per_sqm: 10, sync_office_rate: true, space_id: 'os-a', recompute_from_rate: false }],
    },
    {
      id: 'lease-2',
      tenantName: 'Al gedaan',
      last_indexation_at: '2026-01-02',
      spaces: [{ id: 'b', monthly_rent: 500, price_per_sqm: 5 }],
    },
  ],
  3,
  '2026-01-01'
);

assert.equal(preview.length, 1);
assert.equal(preview[0].tenantName, 'TrackLab');
assert.equal(preview[0].totalOld, 1000);
assert.equal(preview[0].totalNew, 1030);
assert.equal(preview[0].lines[0].newRate, 10.3);
assert.equal(preview[0].lines[0].syncOfficeRate, true);
assert.equal(preview[0].lines[0].spaceId, 'os-a');
assert.equal(openInvoiceAmount(1000, 200, 300), 500);
assert.equal(openInvoiceAmount(100, 80, 30), 0);

// Bedrijfsruimte Hal 4 fixture: annual €37.50/m², 352 m² → €1.100/maand exclusive.
const halOffice = { space_type: 'bedrijfsruimte', square_footage: 352, rate_per_sqm: 37.5, is_shared: false };
const halLease = { id: 'ls-hal4', space_id: 'os-hal4', monthly_rent: 1100, price_per_sqm: 37.5 };
const effective = effectiveIndexationSpace(halLease, halOffice);
assert.equal(effective.price_per_sqm, 37.5);
assert.equal(effective.monthly_rent, 1100);
assert.equal(effective.sync_office_rate, true);
assert.equal(effective.recompute_from_rate, true);

const raised = pendingIndexation(
  [{ id: 'lease-hal', tenantName: 'TrackLab', spaces: [effective] }],
  3,
  '2026-01-01'
);
assert.equal(raised[0].lines[0].oldRent, 1100);
assert.equal(raised[0].lines[0].newRent, 1133.15);
assert.equal(raised[0].lines[0].oldRate, 37.5);
assert.equal(raised[0].lines[0].newRate, 38.63);

// Bug: raising only lease_spaces leaves invoices on the old office rate.
const afterLeaseOnly = billedCatalogRent(halOffice, 38.63, 1133, 21);
assert.equal(afterLeaseOnly.monthly, 1100, 'lease-only raise must not change invoices while office rate stays 37.50');

// Fix: also raise office_spaces.rate_per_sqm so billedCatalogRent picks up the new price.
const afterOfficeSync = billedCatalogRent({ ...halOffice, rate_per_sqm: 38.63 }, 38.63, 1133, 21);
assert.equal(afterOfficeSync.monthly, 1133.15, 'synced office rate must flow into bedrijfsruimte invoices');
assert.equal(afterOfficeSync.rate, 38.63);

// Prefer live office rate when lease_spaces drifted behind.
const drifted = effectiveIndexationSpace(
  { id: 'ls-2', space_id: 'os-2', monthly_rent: 1000, price_per_sqm: 30 },
  { space_type: 'bedrijfsruimte', square_footage: 352, rate_per_sqm: 37.5, is_shared: false }
);
assert.equal(drifted.price_per_sqm, 37.5);
assert.equal(drifted.monthly_rent, 1100);
assert.equal(drifted.sync_office_rate, true);

// Fixed diversen: square_footage is the euro fee, not m² — raise by % only, never fee × rate.
const fixedDiversen = effectiveIndexationSpace(
  { id: 'ls-d', space_id: 'os-d', monthly_rent: 50, price_per_sqm: 50 },
  { space_type: 'diversen', diversen_calculation: 'fixed', square_footage: 50, rate_per_sqm: null, is_shared: false }
);
assert.equal(fixedDiversen.sync_office_rate, false);
assert.equal(fixedDiversen.recompute_from_rate, false);
assert.equal(fixedDiversen.square_footage, 0);
assert.equal(fixedDiversen.monthly_rent, 50);
const fixedRaised = pendingIndexation(
  [{ id: 'lease-fixed', tenantName: 'Parkeren', spaces: [fixedDiversen] }],
  3,
  '2026-01-01'
);
assert.equal(fixedRaised[0].lines[0].oldRent, 50);
assert.equal(fixedRaised[0].lines[0].newRent, 51.5);
assert.equal(fixedRaised[0].lines[0].newRate, 51.5);
assert.equal(fixedRaised[0].lines[0].syncOfficeRate, false);

// quantity_price diversen: monthly total in price_per_sqm, empty square_footage — must not become 0.
const qtyDiversen = effectiveIndexationSpace(
  { id: 'ls-q', space_id: 'os-q', monthly_rent: 120, price_per_sqm: 120 },
  {
    space_type: 'diversen',
    diversen_calculation: 'quantity_price',
    square_footage: null,
    rate_per_sqm: null,
    is_shared: false,
  }
);
assert.equal(qtyDiversen.monthly_rent, 120);
assert.equal(qtyDiversen.recompute_from_rate, false);
assert.equal(qtyDiversen.sync_office_rate, false);
const qtyRaised = pendingIndexation(
  [{ id: 'lease-qty', tenantName: 'Opslag', spaces: [qtyDiversen] }],
  10,
  '2026-01-01'
);
assert.equal(qtyRaised[0].lines[0].oldRent, 120);
assert.equal(qtyRaised[0].lines[0].newRent, 132);
assert.equal(qtyRaised[0].lines[0].newRate, 132);

// Shared room with live rate: still index the lease line, but do not sync office_spaces.
const shared = effectiveIndexationSpace(
  { id: 'ls-s', space_id: 'os-shared', monthly_rent: 200, price_per_sqm: 10 },
  { space_type: 'diversen', diversen_calculation: 'per_sqm', square_footage: 20, rate_per_sqm: 10, is_shared: true }
);
assert.equal(shared.monthly_rent, 200);
assert.equal(shared.recompute_from_rate, true);
assert.equal(shared.sync_office_rate, false);
const sharedRaised = pendingIndexation(
  [{ id: 'lease-shared', tenantName: 'Deel', spaces: [shared] }],
  5,
  '2026-01-01'
);
assert.equal(sharedRaised[0].lines[0].newRent, 210);
assert.equal(sharedRaised[0].lines[0].newRate, 10.5);
assert.equal(sharedRaised[0].lines[0].syncOfficeRate, false);

// Flat monthly rent with no €/m²: must not write the fee into price_per_sqm.
const flatLease = { id: 'ls-flat', space_id: 'os-flat', monthly_rent: 250, price_per_sqm: 0 };
const flatOffice = {
  space_type: 'kantoor',
  square_footage: 24,
  rate_per_sqm: null,
  is_shared: false,
};
const flat = effectiveIndexationSpace(flatLease, flatOffice);
assert.equal(flat.monthly_rent, 250);
assert.equal(flat.price_per_sqm, 0);
assert.equal(flat.recompute_from_rate, false);
assert.equal(flat.sync_office_rate, false);
const flatRaised = pendingIndexation(
  [{ id: 'lease-flat', tenantName: 'Flat', spaces: [flat] }],
  4,
  '2026-01-01'
);
assert.equal(flatRaised[0].lines[0].oldRent, 250);
assert.equal(flatRaised[0].lines[0].newRent, 260);
assert.equal(flatRaised[0].lines[0].oldRate, 0);
assert.equal(flatRaised[0].lines[0].newRate, 0);
// After Doorvoeren, invoices must still bill the flat month — not 24 × 260.
assert.equal(
  billedCatalogRent(flatOffice, flatRaised[0].lines[0].newRate, flatRaised[0].lines[0].newRent, 21).monthly,
  260
);

console.log('rentIndexation.test.ts ok');
