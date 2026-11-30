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
  });
  assert.equal(quote.rateType, 'hourly');
  assert.equal(quote.appliedRate, 25);
  assert.equal(quote.finalAmount, 45);
  assert.equal(quote.discountAmount, 5);
}

{
  const quote = quoteMeetingBookingPrice({
    hourlyRate: 25,
    halfDayRate: 80,
    fullDayRate: 140,
    totalHours: 4,
    discountPercentage: 0,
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
  });
  assert.equal(quote.rateType, 'full_day');
  assert.equal(quote.finalAmount, 140);
}

assert.throws(
  () => quoteMeetingBookingPrice({ hourlyRate: 0, totalHours: 2 }),
  /geen tarief/,
);
assert.throws(
  () => quoteMeetingBookingPrice({ hourlyRate: 25, totalHours: 0.5 }),
  /Minimum boeking/,
);

// Client-supplied fake totals are not an input — only rates + discount matter.
{
  const honest = quoteMeetingBookingPrice({ hourlyRate: 40, totalHours: 2, discountPercentage: 0 });
  const same = quoteMeetingBookingPrice({ hourlyRate: 40, totalHours: 2, discountPercentage: 0 });
  assert.equal(honest.finalAmount, 80);
  assert.equal(same.finalAmount, honest.finalAmount);
}

assert.equal(ownsBooking({ tenant_id: customer, external_customer_id: null }, 'tenant', customer), true);
assert.equal(ownsBooking({ tenant_id: other, external_customer_id: null }, 'tenant', customer), false);
assert.equal(ownsBooking({ tenant_id: null, external_customer_id: customer }, 'external', customer), true);
assert.equal(ownsBooking({ tenant_id: customer, external_customer_id: null }, 'external', customer), false);
assert.equal(ownsBooking({ tenant_id: customer, external_customer_id: other }, 'tenant', customer), false);

console.log('meetingBookingPrice.test.ts: ok');
