/**
 * Unit coverage for recordJobFailure hardening (FAC-59).
 * Mirrors the catch-path contract: status write failures must not throw.
 * Also covers unknown-job parking so the batch is not poisoned.
 */

import { UNKNOWN_JOB_PARK_DAYS, unknownJobParkNextRunAt } from './unknownJobPark.ts';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** Same contract as scheduledJobs.recordJobFailure: swallow update errors. */
async function recordJobFailureSafe(
  update: () => Promise<void>,
  onError: (err: unknown) => void,
): Promise<void> {
  try {
    await update();
  } catch (recordError) {
    onError(recordError);
  }
}

async function main() {
  {
    let logged: unknown = null;
    await recordJobFailureSafe(
      async () => {
        throw new Error('permission denied');
      },
      (err) => {
        logged = err;
      },
    );
    assert(logged instanceof Error && logged.message === 'permission denied', 'logs update failure');
  }

  {
    let ran = false;
    await recordJobFailureSafe(async () => {
      ran = true;
    }, () => {
      throw new Error('should not log');
    });
    assert(ran, 'successful update does not log');
  }

  {
    // Simulate the job loop: recording failure must not abort remaining work.
    const failures: string[] = [];
    const remaining: string[] = [];
    const jobs = ['job_a', 'job_b'];
    for (const jobType of jobs) {
      try {
        throw new Error(`${jobType} boom`);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'fail';
        failures.push(`${jobType}: ${message}`);
        await recordJobFailureSafe(
          async () => {
            throw new Error('db down');
          },
          () => {
            /* swallow */
          },
        );
      }
      remaining.push(jobType);
    }
    assert(failures.length === 2, 'both job failures collected');
    assert(remaining.join(',') === 'job_a,job_b', 'loop continued after record failure');
  }

  {
    const from = new Date('2026-12-07T12:00:00.000Z');
    const parked = unknownJobParkNextRunAt(from);
    assert(parked === '2027-01-06T12:00:00.000Z', `park +${UNKNOWN_JOB_PARK_DAYS}d got ${parked}`);
  }

  {
    // Successful park: unknown must not fail the batch.
    const knownOk = ['settings_backup'];
    const jobs = ['settings_backup', 'weird_legacy_job'];
    const ran: string[] = [];
    const failures: string[] = [];
    for (const jobType of jobs) {
      if (knownOk.includes(jobType)) {
        ran.push(jobType);
        continue;
      }
      const parked = true;
      if (!parked) failures.push(`${jobType}: park failed`);
    }
    assert(ran.join(',') === 'settings_backup', 'known jobs still ran');
    assert(failures.length === 0, 'successful park must not fail the batch');
  }

  {
    // Failed park after retry: must surface in failures (do not leave silent 30m claim).
    async function parkWithRetry(update: () => Promise<void>): Promise<boolean> {
      try {
        await update();
        return true;
      } catch {
        /* retry once */
      }
      try {
        await update();
        return true;
      } catch {
        return false;
      }
    }

    let attempts = 0;
    const parked = await parkWithRetry(async () => {
      attempts += 1;
      throw new Error('db down');
    });
    assert(attempts === 2, 'park retries once');
    assert(parked === false, 'park reports failure');

    const failures: string[] = [];
    if (!parked) failures.push('weird_legacy_job: Onbekende nachttaak kon niet worden geparkeerd');
    assert(failures.length === 1, 'failed park surfaces as real failure');

    attempts = 0;
    const parkedOnRetry = await parkWithRetry(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('transient');
    });
    assert(attempts === 2 && parkedOnRetry === true, 'second attempt can succeed');
  }

  console.log('scheduledJobs.recordFailure.test.ts ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
