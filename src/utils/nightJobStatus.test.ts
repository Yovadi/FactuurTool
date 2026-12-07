import {
  formatNightJobDateTime,
  isNightJobEnabled,
  isOverviewNightJob,
  nightJobLabel,
  STALE_GRACE_MS,
  summarizeNightJobs,
  type NightJobRow,
} from './nightJobStatus';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

assert(nightJobLabel('generate_monthly_invoices') === 'Maandhuurfacturen', 'rent label');
assert(nightJobLabel('generate_meeting_room_invoices') === 'Zaalfacturen', 'meeting label');
assert(nightJobLabel('unknown_job') === 'unknown_job', 'fallback label');

assert(isNightJobEnabled(true) === true, 'true enabled');
assert(isNightJobEnabled(false) === false, 'false disabled');
assert(isNightJobEnabled('false') === false, 'string false is not enabled');
assert(isNightJobEnabled('true') === false, 'string true is not enabled');
assert(isNightJobEnabled(1) === true, 'numeric 1 enabled');
assert(isNightJobEnabled(0) === false, 'numeric 0 disabled');
assert(isNightJobEnabled(null) === false, 'null disabled');

const base: NightJobRow = {
  job_type: 'complete_past_bookings',
  last_run_at: '2026-11-30T01:15:00.000Z',
  next_run_at: '2026-12-01T01:15:00.000Z',
  is_enabled: true,
  last_run_status: 'ok',
  last_error: null,
};

const now = new Date('2026-11-30T12:00:00.000Z');

const ok = summarizeNightJobs([base], now);
assert(ok.health === 'ok', 'healthy jobs are ok');
assert(ok.headline === 'Nachttaken OK', 'ok headline');
assert(ok.detail.includes('1 actief'), 'ok detail names active count');
assert(ok.latestRunAt === base.last_run_at, 'latest run');
assert(ok.jobs[0].status === 'ok', 'display status ok');

const failed = summarizeNightJobs([
  { ...base, last_run_status: 'error', last_error: 'Database time-out' },
], now);
assert(failed.health === 'error', 'error status wins');
assert(failed.headline === 'Laatste nachttaak mislukt', 'single failure headline');
assert(failed.jobs[0].error === 'Database time-out', 'error text');

assert(isOverviewNightJob('complete_past_bookings') === true, 'ops job counts on Overzicht');
assert(isOverviewNightJob('settings_backup') === false, 'backup excluded from Overzicht signal');

const multiFail = summarizeNightJobs([
  { ...base, last_run_status: 'error', last_error: 'A' },
  {
    ...base,
    job_type: 'generate_monthly_invoices',
    last_run_status: 'error',
    last_error: 'B',
  },
], now);
assert(multiFail.health === 'error', 'multi failure');
assert(multiFail.headline === 'Nachttaken mislukt', 'plural failure headline');

const backupOnly = summarizeNightJobs([
  { ...base, is_enabled: false },
  {
    ...base,
    job_type: 'settings_backup',
    is_enabled: true,
    last_run_status: 'ok',
  },
], now);
assert(backupOnly.health === 'idle', 'backup alone is not Nachttaken actief');
assert(backupOnly.headline === 'Nachttaken uit', 'backup alone reads as night jobs off');
assert(!backupOnly.detail.includes('1 actief'), 'backup alone must not say 1 actief');

const backupFailOnly = summarizeNightJobs([
  { ...base, is_enabled: false },
  {
    ...base,
    job_type: 'settings_backup',
    is_enabled: true,
    last_run_status: 'error',
    last_error: 'OneDrive weg',
  },
], now);
assert(backupFailOnly.health === 'idle', 'backup failure does not drive Overzicht health');

const realPlusBackup = summarizeNightJobs([
  base,
  {
    ...base,
    job_type: 'settings_backup',
    is_enabled: true,
    last_run_status: 'ok',
  },
], now);
assert(realPlusBackup.health === 'ok', 'real job still OK with backup on');
assert(realPlusBackup.detail.includes('1 actief'), 'active count excludes backup');

const staleAt = new Date(now.getTime() - STALE_GRACE_MS - 60_000).toISOString();
const stale = summarizeNightJobs([
  { ...base, last_run_status: 'ok', next_run_at: staleAt },
], now);
assert(stale.health === 'stale', 'overdue next_run is stale');
assert(stale.headline === 'Nachttaken blijven hangen', 'stale headline');

const idle = summarizeNightJobs([
  { ...base, is_enabled: false },
], now);
assert(idle.health === 'idle', 'all disabled is idle');
assert(idle.headline === 'Nachttaken uit', 'idle headline says off');
assert(idle.detail.includes('Automatiseringen'), 'idle points to toggles');
assert(idle.jobs[0].status === 'disabled', 'disabled display');

const stringFalse = summarizeNightJobs([
  { ...base, is_enabled: 'false' as unknown as boolean },
], now);
assert(stringFalse.health === 'idle', 'string false must not show OK');

const unknown = summarizeNightJobs([
  { ...base, last_run_status: null },
], now);
assert(unknown.health === 'ok', 'missing status still ok when not stale');
assert(unknown.jobs[0].status === 'unknown', 'unknown when null');

assert(formatNightJobDateTime(null) === '—', 'empty datetime');
assert(formatNightJobDateTime('2026-11-30T01:15:00.000Z').includes('2026'), 'formatted datetime');

console.log('nightJobStatus.test.ts ok');
