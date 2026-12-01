/** Helpers for Vergaderruimte day-ops view (booking tiles on a timeline). */

export type DayViewBooking = {
  id: string;
  booking_date: string;
  start_time: string;
  end_time: string;
  status: 'pending' | 'confirmed' | 'cancelled' | 'completed' | string;
  booking_type?: 'tenant' | 'external' | string | null;
};

export type DayViewFilter = 'upcoming' | 'internal' | 'external' | 'all' | 'cancelled';

export const DAY_VIEW_START_HOUR = 8;
export const DAY_VIEW_END_HOUR = 18;
/** Half-hour slots from start (inclusive) to end (exclusive). */
export const DAY_VIEW_SLOT_MINUTES = 30;

export function parseTimeToMinutes(time: string): number {
  const [h, m] = (time || '00:00').substring(0, 5).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function formatDayViewDateLabel(isoDate: string): string {
  const date = new Date(`${isoDate}T12:00:00`);
  return date.toLocaleDateString('nl-NL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function shiftIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return next.toISOString().slice(0, 10);
}

export function matchesDayViewFilter(booking: DayViewBooking, filter: DayViewFilter, todayIso: string): boolean {
  if (filter === 'cancelled') return booking.status === 'cancelled';
  if (booking.status === 'cancelled' && filter !== 'all') return false;
  if (filter === 'upcoming') {
    return booking.booking_date >= todayIso && booking.status !== 'cancelled';
  }
  if (filter === 'internal') return booking.booking_type !== 'external';
  if (filter === 'external') return booking.booking_type === 'external';
  return true;
}

export function filterBookingsForDayView<T extends DayViewBooking>(
  bookings: T[],
  dayIso: string,
  filter: DayViewFilter,
  todayIso: string,
): T[] {
  return bookings
    .filter((b) => b.booking_date === dayIso)
    .filter((b) => matchesDayViewFilter(b, filter, todayIso))
    .sort((a, b) => parseTimeToMinutes(a.start_time) - parseTimeToMinutes(b.start_time));
}

export type BookingTileLayout = {
  topPx: number;
  heightPx: number;
  startLabel: string;
  endLabel: string;
};

/** Position a booking on the day timeline. Clamps to visible office hours. */
export function bookingTileLayout(
  booking: Pick<DayViewBooking, 'start_time' | 'end_time'>,
  opts: { startHour?: number; endHour?: number; pixelsPerHour?: number } = {},
): BookingTileLayout {
  const startHour = opts.startHour ?? DAY_VIEW_START_HOUR;
  const endHour = opts.endHour ?? DAY_VIEW_END_HOUR;
  const pixelsPerHour = opts.pixelsPerHour ?? 64;
  const dayStart = startHour * 60;
  const dayEnd = endHour * 60;
  const start = Math.max(dayStart, parseTimeToMinutes(booking.start_time));
  const end = Math.min(dayEnd, parseTimeToMinutes(booking.end_time));
  const duration = Math.max(30, end - start);
  return {
    topPx: ((start - dayStart) / 60) * pixelsPerHour,
    heightPx: (duration / 60) * pixelsPerHour,
    startLabel: (booking.start_time || '').substring(0, 5),
    endLabel: (booking.end_time || '').substring(0, 5),
  };
}

export function dayViewHourLabels(
  startHour = DAY_VIEW_START_HOUR,
  endHour = DAY_VIEW_END_HOUR,
): string[] {
  const labels: string[] = [];
  for (let h = startHour; h <= endHour; h += 1) {
    labels.push(`${String(h).padStart(2, '0')}:00`);
  }
  return labels;
}

/** Accept/Reject (and similar) only after the tile is focused, and only for pending. */
export function showBookingPrimaryActions(
  status: string | null | undefined,
  focused: boolean,
): boolean {
  return focused && status === 'pending';
}
