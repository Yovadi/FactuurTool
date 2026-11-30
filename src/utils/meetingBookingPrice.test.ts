import assert from 'node:assert/strict';
import {
  hoursBetween,
  ownsBooking,
  quoteMeetingBookingPrice,
} from './meetingBookingPrice.ts';

const customer = '11111111-1111-1111-1111-111111111111';
const other = '22222222-2222-2222-2222-222222222222';

assert.equal(hoursBetween('09:00', '10:30'), 1.5);
assert.equal(hoursBetween('09:00:00', '13:00:00'), 4);

{
  const quote = quoteMeetingBookingPrice({
    hourlyRate: 25,
    halfDayRate: 80,
    fullDayRate: 140,
    totalHours: 2,
    discountPercentage: 10,
    customerVatRate: 21,
  });
  assert.equal(quote.rateType, 'hourly');
  assert.equal(quote.appliedRate, 25);
  assert.equal(quote.finalAmount, 45);
  assert.equal(quote.discountAmount, 5);
  assert.equal(quote.vatRate, 21);
}

{
  const quote = quoteMeetingBookingPrice({
    hourlyRate: 25,
    halfDayRate: 80,
    fullDayRate: 140,
    totalHours: 4,
    discountPercentage: 0,
    customerVatRate: 21,
  });
  assert.equal(quote.rateType, 'half_day');
  assert.equal(quote.finalAmount, 80);
}

{
  const quote = quoteMeetingBookingPrice({
    hourlyRate: 25,
    halfDayRate: 0,
    fullDayRate: 140,
    totalHours: 8,
    discountPercentage: 0,
    customerVatRate: 21,
  });
  assert.equal(quote.rateType, 'full_day');
  assert.equal(quote.finalAmount, 140);
}

// 0% VAT: exclusive rates are grossed with 21% before discount (staff / zeroVatPrice rules).
{
  const quote = quoteMeetingBookingPrice({
    hourlyRate: 15,
    totalHours: 2,
    discountPercentage: 10,
    customerVatRate: 0,
  });
  assert.equal(quote.vatRate, 0);
  assert.equal(quote.appliedRate, 18.15);
  assert.equal(quote.hourly, 18.15);
  // gross 36.30, 10% discount 3.63 → 32.67
  assert.equal(quote.discountAmount, 3.63);
  assert.equal(quote.finalAmount, 32.67);
}

{
  const quote = quoteMeetingBookingPrice({
    hourlyRate: 25,
    halfDayRate: 80,
    totalHours: 4,
    discountPercentage: 0,
    customerVatRate: 0,
  });
  assert.equal(quote.rateType, 'half_day');
  assert.equal(quote.appliedRate, 96.8);
  assert.equal(quote.finalAmount, 96.8);
}

assert.throws(
  () => quoteMeetingBookingPrice({ hourlyRate: 0, totalHours: 2 }),
  /geen tarief/,
);
assert.throws(
  () => quoteMeetingBookingPrice({ hourlyRate: 25, totalHours: 0.5 }),
  /Minimum boeking/,
);

assert.equal(ownsBooking({ tenant_id: customer, external_customer_id: null }, 'tenant', customer), true);
assert.equal(ownsBooking({ tenant_id: other, external_customer_id: null }, 'tenant', customer), false);
assert.equal(ownsBooking({ tenant_id: null, external_customer_id: customer }, 'external', customer), true);
assert.equal(ownsBooking({ tenant_id: customer, external_customer_id: null }, 'external', customer), false);
assert.equal(ownsBooking({ tenant_id: customer, external_customer_id: other }, 'tenant', customer), false);

console.log('meetingBookingPrice.test.ts: ok');
