import { useEffect, useRef, useState } from 'react';
import { ArrowRight, CheckCircle, AlertTriangle, XCircle, Zap, Clock } from 'lucide-react';
import {
  formatNightJobDateTime,
  isOverviewNightJob,
  type NightJobHealth,
  type NightJobSummary,
} from '../utils/nightJobStatus';
import { shouldAutoExpandNightJobs } from '../utils/nightJobAutoExpand';

type NightJobStatusPanelProps = {
  onNavigateToAutomations?: () => void;
  /** When false (hidden Overzicht tab), parent skips polling; used for auto-expand reset. */
  isActive?: boolean;
  summary: NightJobSummary | null;
  loadError?: boolean;
  /** Bumps after each active fetch from useNightJobSummary. */
  fetchGeneration?: number;
};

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

export function NightJobStatusPanel({
  onNavigateToAutomations,
  isActive = true,
  summary,
  loadError = false,
  fetchGeneration = 0,
}: NightJobStatusPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const userCollapsedRef = useRef(false);
  const pendingFreshExpandRef = useRef(false);
  const baselineGenerationRef = useRef(0);
  const fetchGenerationRef = useRef(fetchGeneration);
  fetchGenerationRef.current = fetchGeneration;

  useEffect(() => {
    if (!isActive) {
      pendingFreshExpandRef.current = false;
      return;
    }
    userCollapsedRef.current = false;
    pendingFreshExpandRef.current = true;
    // Snapshot current generation; wait for a newer fetch after this activation.
    baselineGenerationRef.current = fetchGenerationRef.current;
  }, [isActive]);

  useEffect(() => {
    if (!isActive || !pendingFreshExpandRef.current) return;
    if (fetchGeneration <= baselineGenerationRef.current) return;

    const shouldExpand = shouldAutoExpandNightJobs({
      isActive,
      pendingFreshExpand: pendingFreshExpandRef.current,
      fetchGeneration,
      baselineGeneration: baselineGenerationRef.current,
      userCollapsed: userCollapsedRef.current,
      health: summary?.health,
    });

    // Consume the pending fresh-expand slot once a newer fetch arrives (match old load(true)).
    pendingFreshExpandRef.current = false;
    if (shouldExpand) {
      setExpanded(true);
    }
  }, [isActive, summary, fetchGeneration]);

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
  // Overzicht details follow staff-facing night jobs; backup stays on Automatiseringen only.
  const detailJobs = summary.health === 'idle'
    ? summary.jobs.filter((job) => isOverviewNightJob(job.job_type))
    : summary.jobs.filter((job) => job.is_enabled && isOverviewNightJob(job.job_type));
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
