import {
  assignOverlapLanes,
  bookingTileLayout,
  filterBookingsForDayView,
  shouldIgnoreContainerActivation,
  matchesDayViewFilter,
  parseTimeToMinutes,
  shiftIsoDate,
  showBookingPrimaryActions,
} from './bookingDayView.ts';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

{
  assert(parseTimeToMinutes('10:00') === 600, '10:00 minutes');
  assert(parseTimeToMinutes('09:30:00') === 570, 'strips seconds');
  assert(shiftIsoDate('2026-04-01', 1) === '2026-04-02', 'shift +1');
  assert(shiftIsoDate('2026-04-01', -1) === '2026-03-31', 'shift -1');
}

{
  const bookings = [
    { id: 'a', booking_date: '2026-04-01', start_time: '15:00', end_time: '17:00', status: 'confirmed', booking_type: 'external' },
    { id: 'b', booking_date: '2026-04-01', start_time: '10:00', end_time: '12:00', status: 'pending', booking_type: 'external' },
    { id: 'c', booking_date: '2026-04-02', start_time: '10:00', end_time: '11:00', status: 'confirmed', booking_type: 'tenant' },
    { id: 'd', booking_date: '2026-04-01', start_time: '13:00', end_time: '14:30', status: 'confirmed', booking_type: 'tenant' },
    { id: 'e', booking_date: '2026-04-01', start_time: '08:00', end_time: '09:00', status: 'cancelled', booking_type: 'tenant' },
  ];

  const day = filterBookingsForDayView(bookings, '2026-04-01', 'upcoming', '2026-04-01');
  assert(day.map((b) => b.id).join(',') === 'b,d,a', 'sorted day bookings; cancelled excluded from upcoming');

  const internal = filterBookingsForDayView(bookings, '2026-04-01', 'internal', '2026-04-01');
  assert(internal.every((b) => b.booking_type === 'tenant'), 'internal filter');
  assert(internal.some((b) => b.id === 'd'), 'internal includes tenant');
  assert(!internal.some((b) => b.id === 'b'), 'internal excludes external');

  const cancelled = filterBookingsForDayView(bookings, '2026-04-01', 'cancelled', '2026-04-01');
  assert(cancelled.length === 1 && cancelled[0].id === 'e', 'cancelled filter');
}

{
  assert(matchesDayViewFilter(
    { id: 'x', booking_date: '2026-03-01', start_time: '10:00', end_time: '11:00', status: 'confirmed' },
    'upcoming',
    '2026-04-01',
  ) === false, 'past not upcoming');
}

{
  const layout = bookingTileLayout({ start_time: '10:00', end_time: '12:00' }, { pixelsPerHour: 64 });
  assert(layout.topPx === 128, '10:00 is 2h after 08:00 → 128px');
  assert(layout.heightPx === 128, '2h height');
  assert(layout.startLabel === '10:00' && layout.endLabel === '12:00', 'labels');
}

{
  assert(showBookingPrimaryActions('pending', true) === true, 'pending+focus shows actions');
  assert(showBookingPrimaryActions('pending', false) === false, 'pending without focus hides');
  assert(showBookingPrimaryActions('confirmed', true) === false, 'confirmed never shows accept');
}

{
  const overlapping = [
    { id: 'a', booking_date: '2026-04-01', start_time: '10:00', end_time: '12:00', status: 'pending' },
    { id: 'b', booking_date: '2026-04-01', start_time: '11:00', end_time: '13:00', status: 'confirmed' },
    { id: 'c', booking_date: '2026-04-01', start_time: '14:00', end_time: '15:00', status: 'confirmed' },
  ];
  const lanes = assignOverlapLanes(overlapping);
  assert(lanes.get('a')?.laneCount === 2, 'overlap cluster has 2 lanes');
  assert(lanes.get('b')?.laneCount === 2, 'overlap peer shares laneCount');
  assert(lanes.get('a')?.lane !== lanes.get('b')?.lane, 'overlapping bookings get different lanes');
  assert(lanes.get('c')?.laneCount === 1 && lanes.get('c')?.lane === 0, 'non-overlap alone in its cluster');
}

{
  const outer = { id: 'outer' };
  const inner = { id: 'inner' };
  assert(shouldIgnoreContainerActivation(inner, outer) === true, 'nested target ignored');
  assert(shouldIgnoreContainerActivation(outer, outer) === false, 'self target handled');
  assert(shouldIgnoreContainerActivation(null, outer) === true, 'null target ignored');
}

console.log('bookingDayView.test.ts ok');
