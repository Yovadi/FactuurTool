/** Server-side meeting-room quote — matches public/booking.html quoteMeetingPrice. */

export type MeetingRateQuote = {
  rateType: 'hourly' | 'half_day' | 'full_day';
  appliedRate: number;
  hourly: number;
  totalHours: number;
  discountPercentage: number;
  discountAmount: number;
  finalAmount: number;
};

export function roundMoney(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function hoursBetween(startTime: string, endTime: string): number {
  const [startHour, startMin] = startTime.slice(0, 5).split(':').map(Number);
  const [endHour, endMin] = endTime.slice(0, 5).split(':').map(Number);
  return ((endHour * 60 + endMin) - (startHour * 60 + startMin)) / 60;
}

export function quoteMeetingBookingPrice(input: {
  hourlyRate: number;
  halfDayRate?: number | null;
  fullDayRate?: number | null;
  totalHours: number;
  discountPercentage?: number | null;
}): MeetingRateQuote {
  const hourly = Number(input.hourlyRate);
  const totalHours = roundMoney(Number(input.totalHours));
  const discountPercentage = Math.max(0, Math.min(100, Number(input.discountPercentage) || 0));

  if (!(hourly > 0)) throw new Error('Voor deze zaal is geen tarief ingesteld');
  if (totalHours < 1) throw new Error('Minimum boeking is 1 uur');

  let rateType: MeetingRateQuote['rateType'];
  let appliedRate: number;
  let subtotal: number;
  const half = Number(input.halfDayRate);
  const full = Number(input.fullDayRate);

  if (totalHours >= 8) {
    rateType = 'full_day';
    appliedRate = Number.isFinite(full) && full > 0 ? full : hourly * 8;
    subtotal = appliedRate;
  } else if (totalHours >= 4) {
    rateType = 'half_day';
    appliedRate = Number.isFinite(half) && half > 0 ? half : hourly * 4;
    subtotal = appliedRate;
  } else {
    rateType = 'hourly';
    appliedRate = hourly;
    subtotal = totalHours * hourly;
  }

  appliedRate = roundMoney(appliedRate);
  subtotal = roundMoney(subtotal);
  const discountAmount = roundMoney((subtotal * discountPercentage) / 100);

  return {
    rateType,
    appliedRate,
    hourly: roundMoney(hourly),
    totalHours,
    discountPercentage,
    discountAmount,
    finalAmount: roundMoney(subtotal - discountAmount),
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
