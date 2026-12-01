import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import {
  SCHEDULED_JOBS_CHANGED_EVENT,
  summarizeNightJobs,
  type NightJobRow,
  type NightJobSummary,
} from './nightJobStatus';

const REFRESH_INTERVAL_MS = 60_000;

/**
 * Shared night-job health for Overzicht attention tile + NightJobStatusPanel.
 * Polls while active; always listens for Automatiseringen toggle events.
 */
export function useNightJobSummary(isActive = true): {
  summary: NightJobSummary | null;
  loadError: boolean;
} {
  const [summary, setSummary] = useState<NightJobSummary | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const applySummary = (rows: NightJobRow[]) => {
      setSummary(summarizeNightJobs(rows));
    };

    const load = async () => {
      const { data, error } = await supabase
        .from('scheduled_jobs')
        .select('job_type, last_run_at, next_run_at, is_enabled, last_run_status, last_error')
        .order('created_at', { ascending: true });

      if (cancelled) return;

      if (error) {
        const fallback = await supabase
          .from('scheduled_jobs')
          .select('job_type, last_run_at, next_run_at, is_enabled')
          .order('created_at', { ascending: true });
        if (cancelled) return;
        if (fallback.error || !fallback.data) {
          setLoadError(true);
          setSummary(null);
          return;
        }
        setLoadError(false);
        applySummary(fallback.data as NightJobRow[]);
        return;
      }

      setLoadError(false);
      applySummary((data || []) as NightJobRow[]);
    };

    const onJobsChanged = () => {
      load();
    };
    window.addEventListener(SCHEDULED_JOBS_CHANGED_EVENT, onJobsChanged);

    if (!isActive) {
      return () => {
        cancelled = true;
        window.removeEventListener(SCHEDULED_JOBS_CHANGED_EVENT, onJobsChanged);
      };
    }

    load();

    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') {
        load();
      }
    };

    window.addEventListener('focus', refreshIfVisible);
    document.addEventListener('visibilitychange', refreshIfVisible);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        load();
      }
    }, REFRESH_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.removeEventListener(SCHEDULED_JOBS_CHANGED_EVENT, onJobsChanged);
      window.removeEventListener('focus', refreshIfVisible);
      document.removeEventListener('visibilitychange', refreshIfVisible);
      window.clearInterval(intervalId);
    };
  }, [isActive]);

  return { summary, loadError };
}
