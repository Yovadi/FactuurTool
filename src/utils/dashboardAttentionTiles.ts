import type { NightJobHealth, NightJobSummary } from './nightJobStatus';
import { formatNightJobDateTime } from './nightJobStatus';

export type AttentionTileKind =
  | 'overdue'
  | 'outstanding'
  | 'draft'
  | 'unbilled'
  | 'nightjobs'
  | 'pending';

export type AttentionTileTone = 'danger' | 'warning' | 'info' | 'success' | 'neutral';

export type AttentionTile = {
  id: AttentionTileKind;
  title: string;
  badge: string;
  tone: AttentionTileTone;
  countLabel: string;
  detail: string;
  cta: string;
  /** Prefer navigate targets already wired on Dashboard. */
  navigate: 'outstanding' | 'te-factureren' | 'automations' | 'pending';
};

export type AttentionTileInput = {
  overdueCount: number;
  overdueAmount: number;
  outstandingCount: number;
  outstandingAmount: number;
  draftCount: number;
  draftAmount: number;
  unbilledCount: number;
  unbilledAmount: number;
  unbilledMonthLabel?: string | null;
  pendingCount: number;
  nightJobSummary: NightJobSummary | null;
  nightJobLoadError?: boolean;
};

const MAX_TILES = 5;

function euro(amount: number): string {
  return '\u20AC' + amount.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function nightJobBadge(health: NightJobHealth): { badge: string; tone: AttentionTileTone } {
  switch (health) {
    case 'error':
      return { badge: 'actie', tone: 'danger' };
    case 'stale':
      return { badge: 'check', tone: 'warning' };
    case 'idle':
      return { badge: 'uit', tone: 'neutral' };
    case 'ok':
    default:
      return { badge: 'OK', tone: 'success' };
  }
}

function buildNightJobTile(
  summary: NightJobSummary | null,
  loadError?: boolean,
): AttentionTile | null {
  if (loadError) {
    return {
      id: 'nightjobs',
      title: 'Nachttaken',
      badge: 'check',
      tone: 'warning',
      countLabel: '?',
      detail: 'Status niet beschikbaar',
      cta: 'Automatiseringen',
      navigate: 'automations',
    };
  }
  if (!summary) return null;

  const { badge, tone } = nightJobBadge(summary.health);
  const countLabel = summary.health === 'ok'
    ? 'OK'
    : summary.health === 'idle'
      ? '—'
      : summary.health === 'error'
        ? '!'
        : '…';

  return {
    id: 'nightjobs',
    title: 'Nachttaken',
    badge,
    tone,
    countLabel,
    detail: summary.health === 'ok' && summary.latestRunAt
      ? `Laatste run ${formatNightJobDateTime(summary.latestRunAt)}`
      : summary.headline,
    cta: 'Automatiseringen',
    navigate: 'automations',
  };
}

/**
 * Build Overzicht attention tiles from the same counts/amounts the Dashboard already loads.
 * Empty actionable buckets are omitted. Cap is 5. Unhealthy Nachttaken are force-kept.
 */
export function buildAttentionTiles(input: AttentionTileInput): AttentionTile[] {
  const tiles: AttentionTile[] = [];

  if (input.overdueCount > 0) {
    tiles.push({
      id: 'overdue',
      title: 'Te laat',
      badge: 'actie',
      tone: 'danger',
      countLabel: String(input.overdueCount),
      detail: `${euro(input.overdueAmount)} open`,
      cta: 'Openstaand',
      navigate: 'outstanding',
    });
  }

  if (input.draftCount > 0) {
    tiles.push({
      id: 'draft',
      title: 'Concept',
      badge: 'review',
      tone: 'warning',
      countLabel: String(input.draftCount),
      detail: `${euro(input.draftAmount)} concepten`,
      cta: 'Concepten',
      navigate: 'outstanding',
    });
  }

  if (input.unbilledCount > 0) {
    tiles.push({
      id: 'unbilled',
      title: 'Te factureren',
      badge: input.unbilledMonthLabel || 'maand',
      tone: 'info',
      countLabel: String(input.unbilledCount),
      detail: `${euro(input.unbilledAmount)} · huur + boekingen`,
      cta: 'Te factureren',
      navigate: 'te-factureren',
    });
  }

  if (input.outstandingCount > 0) {
    tiles.push({
      id: 'outstanding',
      title: 'Openstaand',
      badge: 'verstuurd',
      tone: 'info',
      countLabel: String(input.outstandingCount),
      detail: `${euro(input.outstandingAmount)} te innen`,
      cta: 'Openstaand',
      navigate: 'outstanding',
    });
  }

  if (input.pendingCount > 0) {
    tiles.push({
      id: 'pending',
      title: 'Boekingen',
      badge: 'wacht',
      tone: 'warning',
      countLabel: String(input.pendingCount),
      detail: input.pendingCount === 1 ? '1 in afwachting' : `${input.pendingCount} in afwachting`,
      cta: 'Bekijken',
      navigate: 'pending',
    });
  }

  const nightTile = buildNightJobTile(input.nightJobSummary, input.nightJobLoadError);
  if (!nightTile) {
    return tiles.slice(0, MAX_TILES);
  }

  const nightNeedsAttention = Boolean(
    input.nightJobLoadError
    || (input.nightJobSummary && input.nightJobSummary.health !== 'ok'),
  );

  if (nightNeedsAttention) {
    // Keep unhealthy night jobs visible; drop least-urgent tiles first (outstanding, then pending).
    const base = [...tiles];
    const dropOrder: AttentionTileKind[] = ['outstanding', 'pending', 'unbilled', 'draft'];
    while (base.length >= MAX_TILES) {
      const dropId = dropOrder.find((id) => base.some((tile) => tile.id === id));
      if (!dropId) {
        base.pop();
        break;
      }
      const index = base.findIndex((tile) => tile.id === dropId);
      base.splice(index, 1);
    }
    return [...base, nightTile].slice(0, MAX_TILES);
  }

  if (tiles.length < MAX_TILES) {
    return [...tiles, nightTile].slice(0, MAX_TILES);
  }

  return tiles.slice(0, MAX_TILES);
}
