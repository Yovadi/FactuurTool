/** Labels and health summary for night automations on the Overzicht dashboard. */

export type NightJobRow = {
  job_type: string;
  last_run_at: string | null;
  next_run_at: string | null;
  is_enabled: boolean;
  last_run_status?: string | null;
  last_error?: string | null;
};

export type NightJobHealth = 'ok' | 'error' | 'stale' | 'idle';

export type NightJobDisplay = {
  job_type: string;
  label: string;
  is_enabled: boolean;
  last_run_at: string | null;
  next_run_at: string | null;
  status: 'ok' | 'error' | 'unknown' | 'disabled';
  error: string | null;
};

export type NightJobSummary = {
  health: NightJobHealth;
  headline: string;
  detail: string;
  latestRunAt: string | null;
  jobs: NightJobDisplay[];
};

const JOB_LABELS: Record<string, string> = {
  generate_monthly_invoices: 'Maandhuurfacturen',
  generate_meeting_room_invoices: 'Zaalfacturen',
  check_expiring_leases: 'Verlopen contracten',
  apply_rent_indexation: 'Huurprijsverhoging',
  complete_past_bookings: 'Boekingen afronden',
  settings_backup: 'Instellingen-backup',
};

/**
 * Backup stays on by default and is not a staff billing/ops night job.
 * Overzicht "Nachttaken actief" / health must ignore it (FAC-67).
 */
export const OVERVIEW_NIGHT_JOB_EXCLUDE = new Set(['settings_backup']);

/** Jobs still due this long after next_run_at are treated as stuck. */
export const STALE_GRACE_MS = 2 * 60 * 60 * 1000;

export function nightJobLabel(jobType: string): string {
  return JOB_LABELS[jobType] || jobType;
}

/** True for jobs that count toward Overzicht Nachttaken OK / actief / attention. */
export function isOverviewNightJob(jobType: string): boolean {
  return Boolean(JOB_LABELS[jobType]) && !OVERVIEW_NIGHT_JOB_EXCLUDE.has(jobType);
}

export function formatNightJobDateTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('nl-NL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function normalizeStatus(raw: string | null | undefined): 'ok' | 'error' | 'unknown' {
  if (raw === 'ok') return 'ok';
  if (raw === 'error') return 'error';
  return 'unknown';
}

/**
 * Only an explicit boolean/number true counts as enabled.
 * Truthy strings like "false" must not light up Overzicht as "Nachttaken OK"
 * when Automatiseringen shows the toggle off.
 */
export function isNightJobEnabled(value: unknown): boolean {
  return value === true || value === 1;
}

/** Browser event so Overzicht refreshes as soon as Automatiseringen toggles a job. */
export const SCHEDULED_JOBS_CHANGED_EVENT = 'hal5-scheduled-jobs-changed';

export function notifyScheduledJobsChanged() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(SCHEDULED_JOBS_CHANGED_EVENT));
}

export function summarizeNightJobs(jobs: NightJobRow[], now: Date = new Date()): NightJobSummary {
  const known = jobs.filter((job) => JOB_LABELS[job.job_type]);
  const displays: NightJobDisplay[] = known.map((job) => {
    if (!isNightJobEnabled(job.is_enabled)) {
      return {
        job_type: job.job_type,
        label: nightJobLabel(job.job_type),
        is_enabled: false,
        last_run_at: job.last_run_at,
        next_run_at: job.next_run_at,
        status: 'disabled',
        error: null,
      };
    }
    return {
      job_type: job.job_type,
      label: nightJobLabel(job.job_type),
      is_enabled: true,
      last_run_at: job.last_run_at,
      next_run_at: job.next_run_at,
      status: normalizeStatus(job.last_run_status),
      error: job.last_run_status === 'error' ? (job.last_error || 'Mislukt') : null,
    };
  });

  // Staff-facing signal: ignore settings_backup so leaving backup on does not read as "Nachttaken OK · 1 actief".
  const overviewJobs = displays.filter((job) => isOverviewNightJob(job.job_type));
  const enabled = overviewJobs.filter((job) => job.is_enabled);
  const latestRunAt = enabled
    .map((job) => job.last_run_at)
    .filter((value): value is string => !!value)
    .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] || null;

  if (enabled.length === 0) {
    const total = overviewJobs.length;
    return {
      health: 'idle',
      headline: total > 0 ? 'Nachttaken uit' : 'Geen actieve nachttaken',
      detail: total > 0
        ? `${total} ${total === 1 ? 'taak staat' : 'taken staan'} uit bij Automatiseringen.`
        : 'Schakel taken in bij Automatiseringen als je ze nodig hebt.',
      latestRunAt,
      jobs: displays,
    };
  }

  const failed = enabled.filter((job) => job.status === 'error');
  if (failed.length > 0) {
    const names = failed.map((job) => job.label).join(', ');
    return {
      health: 'error',
      headline: failed.length === 1 ? 'Laatste nachttaak mislukt' : 'Nachttaken mislukt',
      detail: `${names}. Bekijk Automatiseringen of de uurtaak-log.`,
      latestRunAt,
      jobs: displays,
    };
  }

  const stale = known.filter((job) => {
    if (!isOverviewNightJob(job.job_type)) return false;
    if (!isNightJobEnabled(job.is_enabled) || !job.next_run_at) return false;
    return new Date(job.next_run_at).getTime() < now.getTime() - STALE_GRACE_MS;
  });
  if (stale.length > 0) {
    const names = stale.map((job) => nightJobLabel(job.job_type)).join(', ');
    return {
      health: 'stale',
      headline: 'Nachttaken blijven hangen',
      detail: `${names} had(den) al moeten draaien. Controleer de uurtaak.`,
      latestRunAt,
      jobs: displays,
    };
  }

  return {
    health: 'ok',
    headline: 'Nachttaken OK',
    detail: latestRunAt
      ? `Laatste run ${formatNightJobDateTime(latestRunAt)} · ${enabled.length} actief`
      : `${enabled.length} ${enabled.length === 1 ? 'taak staat' : 'taken staan'} klaar; nog geen run geregistreerd.`,
    latestRunAt,
    jobs: displays,
  };
}
