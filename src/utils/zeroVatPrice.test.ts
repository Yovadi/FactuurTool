import {
  amountWithEmbeddedVat,
  annualHallInvoiceLine,
  billableBeforeDiscount,
  billedCatalogRent,
  billedLeaseMonthly,
  billedRentAmount,
  invoiceDisplayedYearlyRate,
  monthlyRentFromRate,
  summarizeMeetingInvoice,
} from './zeroVatPrice';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

assert(amountWithEmbeddedVat(15, 21) === 15, '21% customer keeps the exclusive hourly rate');
assert(amountWithEmbeddedVat(15, 0) === 18.15, '0% customer is billed 15 + 21% inside the rate');
assert(amountWithEmbeddedVat(15 * 2, 0) === 36.3, 'two hours at 15 become 36.30');

assert(billableBeforeDiscount(13.5, 1.5, 21, null) === 15, '21% customer keeps the exclusive booking total');
assert(billableBeforeDiscount(13.5, 1.5, 0, null) === 18.15, '0% customer grosses an exclusive booking');
assert(billableBeforeDiscount(16.33, 1.82, 0, 0) === 18.15, 'already embedded booking is not grossed again');

const coppis = summarizeMeetingInvoice(
  [
    { total_amount: 13.5, discount_amount: 1.5, vat_rate: null },
    { total_amount: 13.5, discount_amount: 1.5, vat_rate: null },
    { total_amount: 13.5, discount_amount: 1.5, vat_rate: null },
  ],
  0,
  10,
);
assert(coppis.before === 54.45, 'three exclusive hours become 54.45');
assert(coppis.discount === 5.45, '10% is taken after the gross-up');
assert(coppis.finalAmount === 49, 'payable amount is 49.00 at 0% VAT');
assert(coppis.vatRate === 0, 'invoice VAT rate stays 0');

assert(billedRentAmount(23, 0, false) === 27.83, 'exclusive 23 at 0% VAT becomes 27.83');
assert(billedRentAmount(27.83, 0, true) === 27.83, 'inclusive rent is not grossed again');

const hal4 = billedCatalogRent(
  { space_type: 'bedrijfsruimte', square_footage: 352, rate_per_sqm: 37.5 },
  37.5,
  1100,
  0,
);
assert(hal4.monthly === 1331, 'Hal 4 is 352 m2 x 37.50 / 12, then plus 21%');
assert(billedLeaseMonthly(
  [{ price_per_sqm: 37.5, monthly_rent: 1100, space: { space_type: 'bedrijfsruimte', square_footage: 352, rate_per_sqm: 37.5 } }],
  0,
  25,
  0,
) === 1356, 'TrackLab manual invoice is the month rent plus the GWE advance');
assert(billedCatalogRent(
  { space_type: 'bedrijfsruimte', square_footage: 352, rate_per_sqm: 37.5 },
  37.5,
  1100,
  21,
).monthly === 1100, '21% customer keeps the exclusive monthly hall rent');

const halLine = annualHallInvoiceLine(1331, 352, 45.38);
assert(halLine.quantity === 352, 'hall line keeps the square metres');
assert(halLine.unitPrice === 45.38, 'hall line stores the yearly €/m²/jaar rate');
assert(halLine.amount === 1331, 'hall line amount stays the exact monthly total');

const hal2Monthly = monthlyRentFromRate('bedrijfsruimte', 383, 35);
assert(hal2Monthly === 1117.08, `Hal 2 is (383×35)/12, got ${hal2Monthly}`);
const hal2Line = annualHallInvoiceLine(hal2Monthly, 383, 35);
assert(hal2Line.quantity === 383, 'Hal 2 quantity is m²');
assert(hal2Line.unitPrice === 35, 'Hal 2 tarief is yearly €35 / m² / jaar');
assert(hal2Line.amount === 1117.08, 'Hal 2 bedrag is monthly rent');

assert(
  invoiceDisplayedYearlyRate(35, 1117.08, 383) === 35,
  'yearly-stored unit price stays €35 / m² / jaar',
);
assert(
  invoiceDisplayedYearlyRate(2.92, 1117.08, 383) === 35.04,
  'monthly-stored unit price is shown as yearly for old drafts',
);

console.log('zero vat price tests passed');
