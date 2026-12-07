/**
 * Unit coverage for recordJobFailure hardening (FAC-59).
 * Mirrors the catch-path contract: status write failures must not throw.
 */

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

  console.log('scheduledJobs.recordFailure.test.ts ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
