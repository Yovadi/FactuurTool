import { bookingDateTime } from './icsExport';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

// Winter (CET, UTC+1): 09:00 Amsterdam = 08:00 UTC
const winter = bookingDateTime('2026-01-15', '09:00');
assert(winter.toISOString() === '2026-01-15T08:00:00.000Z', `winter 09:00 Amsterdam → UTC, got ${winter.toISOString()}`);

// Summer (CEST, UTC+2): 09:00 Amsterdam = 07:00 UTC
const summer = bookingDateTime('2026-07-15', '09:00');
assert(summer.toISOString() === '2026-07-15T07:00:00.000Z', `summer 09:00 Amsterdam → UTC, got ${summer.toISOString()}`);

const withSeconds = bookingDateTime('2026-01-15', '14:30:00');
assert(withSeconds.toISOString() === '2026-01-15T13:30:00.000Z', `time with seconds, got ${withSeconds.toISOString()}`);

console.log('ics export timezone tests passed');
