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
      spaces: [{ id: 'a', monthly_rent: 1000, price_per_sqm: 10, sync_office_rate: true, space_id: 'os-a' }],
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
const halOffice = { space_type: 'bedrijfsruimte', square_footage: 352, rate_per_sqm: 37.5 };
const halLease = { id: 'ls-hal4', space_id: 'os-hal4', monthly_rent: 1100, price_per_sqm: 37.5 };
const effective = effectiveIndexationSpace(halLease, halOffice);
assert.equal(effective.price_per_sqm, 37.5);
assert.equal(effective.monthly_rent, 1100);
assert.equal(effective.sync_office_rate, true);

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
  { space_type: 'bedrijfsruimte', square_footage: 352, rate_per_sqm: 37.5 }
);
assert.equal(drifted.price_per_sqm, 37.5);
assert.equal(drifted.monthly_rent, 1100);
assert.equal(drifted.sync_office_rate, true);

// Fixed diversen stays on lease storage; do not touch office rate_per_sqm.
const diversen = effectiveIndexationSpace(
  { id: 'ls-d', space_id: 'os-d', monthly_rent: 50, price_per_sqm: 50 },
  { space_type: 'diversen', diversen_calculation: 'fixed', rate_per_sqm: null }
);
assert.equal(diversen.sync_office_rate, false);
assert.equal(diversen.monthly_rent, 50);

console.log('rentIndexation.test.ts ok');
