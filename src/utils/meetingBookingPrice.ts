/** Server-side meeting-room quote — matches staff booking VAT rules. */

import { amountWithEmbeddedVat } from './zeroVatPrice.ts';

export type MeetingRateQuote = {
  rateType: 'hourly' | 'half_day' | 'full_day';
  appliedRate: number;
  hourly: number;
  totalHours: number;
  discountPercentage: number;
  discountAmount: number;
  finalAmount: number;
  vatRate: number;
};

export function roundMoney(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function hoursBetween(startTime: string, endTime: string): number {
  const [startHour, startMin] = startTime.slice(0, 5).split(':').map(Number);
  const [endHour, endMin] = endTime.slice(0, 5).split(':').map(Number);
  return ((endHour * 60 + endMin) - (startHour * 60 + startMin)) / 60;
}

/**
 * Quote a booking the same way staff UI stores it:
 * exclusive room rates → embed 21% when customer VAT is 0% → then discount.
 * Stored vat_rate stays 0 for those customers (invoicing treats that as alreadyEmbedded).
 */
export function quoteMeetingBookingPrice(input: {
  hourlyRate: number;
  halfDayRate?: number | null;
  fullDayRate?: number | null;
  totalHours: number;
  discountPercentage?: number | null;
  customerVatRate?: number | null;
}): MeetingRateQuote {
  const exclusiveHourly = Number(input.hourlyRate);
  const totalHours = roundMoney(Number(input.totalHours));
  const discountPercentage = Math.max(0, Math.min(100, Number(input.discountPercentage) || 0));
  const vatRate = input.customerVatRate === null || input.customerVatRate === undefined
    ? 21
    : Number(input.customerVatRate);

  if (!(exclusiveHourly > 0)) throw new Error('Voor deze zaal is geen tarief ingesteld');
  if (totalHours < 1) throw new Error('Minimum boeking is 1 uur');

  let rateType: MeetingRateQuote['rateType'];
  let exclusiveApplied: number;
  let exclusiveSubtotal: number;
  const half = Number(input.halfDayRate);
  const full = Number(input.fullDayRate);

  if (totalHours >= 8) {
    rateType = 'full_day';
    exclusiveApplied = Number.isFinite(full) && full > 0 ? full : exclusiveHourly * 8;
    exclusiveSubtotal = exclusiveApplied;
  } else if (totalHours >= 4) {
    rateType = 'half_day';
    exclusiveApplied = Number.isFinite(half) && half > 0 ? half : exclusiveHourly * 4;
    exclusiveSubtotal = exclusiveApplied;
  } else {
    rateType = 'hourly';
    exclusiveApplied = exclusiveHourly;
    exclusiveSubtotal = totalHours * exclusiveHourly;
  }

  exclusiveApplied = roundMoney(exclusiveApplied);
  exclusiveSubtotal = roundMoney(exclusiveSubtotal);

  // Same as BookingCalendar / MeetingRoomBookings: embed before discount.
  const appliedRate = amountWithEmbeddedVat(exclusiveApplied, vatRate);
  const grossAmount = amountWithEmbeddedVat(exclusiveSubtotal, vatRate);
  const discountAmount = roundMoney((grossAmount * discountPercentage) / 100);

  return {
    rateType,
    appliedRate,
    // Staff stores hourly_rate as the billed applied rate (embedded when vat=0).
    hourly: appliedRate,
    totalHours,
    discountPercentage,
    discountAmount,
    finalAmount: roundMoney(grossAmount - discountAmount),
    vatRate,
  };
}

export function ownsBooking(
  booking: { tenant_id?: string | null; external_customer_id?: string | null },
  customerType: 'tenant' | 'external',
  customerId: string,
): boolean {
  if (customerType === 'tenant') {
    return booking.tenant_id === customerId && !booking.external_customer_id;
  }
  return booking.external_customer_id === customerId && !booking.tenant_id;
}
