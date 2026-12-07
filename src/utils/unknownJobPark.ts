/** Park unrecognized scheduled job types so a 30-minute claim lease cannot re-fire. */

export const UNKNOWN_JOB_PARK_DAYS = 30;

/** next_run_at after parking an unknown job type. */
export function unknownJobParkNextRunAt(from: Date = new Date(), days = UNKNOWN_JOB_PARK_DAYS): string {
  const next = new Date(from.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString();
}
