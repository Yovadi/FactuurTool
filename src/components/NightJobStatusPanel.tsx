import { useEffect, useRef, useState } from 'react';
import { ArrowRight, CheckCircle, AlertTriangle, XCircle, Zap, Clock } from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  formatNightJobDateTime,
  SCHEDULED_JOBS_CHANGED_EVENT,
  summarizeNightJobs,
  type NightJobHealth,
  type NightJobRow,
  type NightJobSummary,
} from '../utils/nightJobStatus';

type NightJobStatusPanelProps = {
  onNavigateToAutomations?: () => void;
  /** When false (hidden Overzicht tab), skip polling; reload when true again. */
  isActive?: boolean;
};

const REFRESH_INTERVAL_MS = 60_000;

const healthTone: Record<NightJobHealth, {
  border: string;
  icon: React.ReactNode;
  badge: string;
}> = {
  ok: {
    border: 'border-dark-700',
    icon: <CheckCircle size={18} className="text-green-400 shrink-0" />,
    badge: 'bg-green-500/10 text-green-400 border-green-500/20',
  },
  error: {
    border: 'border-red-800/60',
    icon: <XCircle size={18} className="text-red-400 shrink-0" />,
    badge: 'bg-red-500/10 text-red-400 border-red-500/20',
  },
  stale: {
    border: 'border-amber-800/60',
    icon: <AlertTriangle size={18} className="text-amber-400 shrink-0" />,
    badge: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  },
  idle: {
    border: 'border-dark-700',
    icon: <Zap size={18} className="text-gray-500 shrink-0" />,
    badge: 'bg-dark-700 text-gray-400 border-dark-600',
  },
};

const statusLabel: Record<string, string> = {
  ok: 'OK',
  error: 'Mislukt',
  unknown: 'Onbekend',
  disabled: 'Uit',
};

export function NightJobStatusPanel({ onNavigateToAutomations, isActive = true }: NightJobStatusPanelProps) {
  const [summary, setSummary] = useState<NightJobSummary | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const userCollapsedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;

    const applySummary = (rows: NightJobRow[], autoExpand: boolean) => {
      const next = summarizeNightJobs(rows);
      setSummary(next);
      if (autoExpand && !userCollapsedRef.current && (next.health === 'error' || next.health === 'stale')) {
        setExpanded(true);
      }
    };

    const load = async (autoExpand: boolean) => {
      const { data, error } = await supabase
        .from('scheduled_jobs')
        .select('job_type, last_run_at, next_run_at, is_enabled, last_run_status, last_error')
        .order('created_at', { ascending: true });

      if (cancelled) return;

      if (error) {
        // Pre-migration DB: columns may be missing — fall back without status fields.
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
        applySummary(fallback.data as NightJobRow[], autoExpand);
        return;
      }

      setLoadError(false);
      applySummary((data || []) as NightJobRow[], autoExpand);
    };

    // Always listen: Overzicht stays mounted (display:none), so toggles in
    // Automatiseringen must refresh this panel even while inactive.
    const onJobsChanged = () => {
      load(false);
    };
    window.addEventListener(SCHEDULED_JOBS_CHANGED_EVENT, onJobsChanged);

    if (!isActive) {
      return () => {
        cancelled = true;
        window.removeEventListener(SCHEDULED_JOBS_CHANGED_EVENT, onJobsChanged);
      };
    }

    userCollapsedRef.current = false;
    load(true);

    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') {
        load(false);
      }
    };

    window.addEventListener('focus', refreshIfVisible);
    document.addEventListener('visibilitychange', refreshIfVisible);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        load(false);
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

  if (loadError) {
    return (
      <div className="bg-dark-900 rounded-lg border border-dark-700 px-4 py-3 flex items-center gap-3 mb-6">
        <AlertTriangle size={18} className="text-amber-400 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-gray-200">Nachttaken-status niet beschikbaar</p>
          <p className="text-xs text-gray-500">Kon de takenlijst niet laden.</p>
        </div>
      </div>
    );
  }

  if (!summary) return null;

  const tone = healthTone[summary.health];
  const detailJobs = summary.health === 'idle'
    ? summary.jobs
    : summary.jobs.filter((job) => job.is_enabled);
  const showExpand = detailJobs.length > 0;

  return (
    <div className={`bg-dark-900 rounded-lg border ${tone.border} mb-6 overflow-hidden`}>
      <div className="px-4 py-3 sm:px-5 flex flex-wrap items-center gap-3">
        {tone.icon}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-gray-100">{summary.headline}</p>
            <span className={`inline-flex items-center text-[11px] px-2 py-0.5 rounded-full border font-medium ${tone.badge}`}>
              Nachttaken
            </span>
          </div>
          <p className="text-xs text-gray-500 mt-0.5">{summary.detail}</p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {showExpand && (
            <button
              type="button"
              onClick={() => {
                setExpanded((v) => {
                  const next = !v;
                  if (!next) userCollapsedRef.current = true;
                  return next;
                });
              }}
              className="text-xs text-gray-400 hover:text-gray-200 px-2 py-1 rounded transition-colors"
            >
              {expanded ? 'Verberg' : 'Details'}
            </button>
          )}
          {onNavigateToAutomations && (
            <button
              type="button"
              onClick={onNavigateToAutomations}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-gold-500 hover:text-gold-400 px-2 py-1 rounded transition-colors"
            >
              Automatiseringen
              <ArrowRight size={12} />
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <div className="border-t border-dark-800 divide-y divide-dark-800">
          {detailJobs.map((job) => (
            <div key={job.job_type} className="px-4 sm:px-5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <p className="text-gray-200 font-medium min-w-[10rem] flex-1">{job.label}</p>
              <span className={`text-[11px] px-2 py-0.5 rounded-full border font-medium ${
                job.status === 'ok'
                  ? 'bg-green-500/10 text-green-400 border-green-500/20'
                  : job.status === 'error'
                    ? 'bg-red-500/10 text-red-400 border-red-500/20'
                    : 'bg-dark-700 text-gray-400 border-dark-600'
              }`}>
                {statusLabel[job.status]}
              </span>
              <span className="inline-flex items-center gap-1 text-xs text-gray-500">
                <Clock size={11} />
                {formatNightJobDateTime(job.last_run_at)}
              </span>
              {job.error && (
                <p className="w-full text-xs text-red-300/90 truncate" title={job.error}>{job.error}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
