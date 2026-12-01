import { buildAttentionTiles } from './dashboardAttentionTiles';
import type { NightJobSummary } from './nightJobStatus';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const okNight: NightJobSummary = {
  health: 'ok',
  headline: 'Nachttaken OK',
  detail: 'Alles gelukt',
  latestRunAt: '2026-03-15T02:12:00.000Z',
  jobs: [],
};

const errorNight: NightJobSummary = {
  health: 'error',
  headline: 'Nachttaken mislukt',
  detail: 'Job X',
  latestRunAt: '2026-03-15T02:12:00.000Z',
  jobs: [],
};

{
  const tiles = buildAttentionTiles({
    overdueCount: 0,
    overdueAmount: 0,
    outstandingCount: 0,
    outstandingAmount: 0,
    draftCount: 0,
    draftAmount: 0,
    unbilledCount: 0,
    unbilledAmount: 0,
    pendingCount: 0,
    nightJobSummary: okNight,
  });
  assert(tiles.length === 1 && tiles[0].id === 'nightjobs', 'empty buckets omit; nachttaken stays');
  assert(tiles[0].navigate === 'automations', 'nachttaken deep-links to automations');
}

{
  const tiles = buildAttentionTiles({
    overdueCount: 29,
    overdueAmount: 32390.16,
    outstandingCount: 18,
    outstandingAmount: 8689,
    draftCount: 6,
    draftAmount: 4820,
    unbilledCount: 16,
    unbilledAmount: 12000,
    unbilledMonthLabel: 'maart',
    pendingCount: 2,
    nightJobSummary: okNight,
  });
  assert(tiles.length === 5, 'cap at five attention tiles');
  assert(
    tiles.map((t) => t.id).join(',') === 'overdue,draft,unbilled,outstanding,pending',
    'ok nachttaken yield to five action tiles',
  );
  assert(tiles[0].countLabel === '29' && tiles[0].navigate === 'outstanding', 'te laat count + openstaand nav');
  assert(tiles[1].countLabel === '6' && tiles[1].cta === 'Concepten', 'concept tile');
  assert(tiles[2].badge === 'maart' && tiles[2].navigate === 'te-factureren', 'te factureren month + nav');
}

{
  const tiles = buildAttentionTiles({
    overdueCount: 29,
    overdueAmount: 32390.16,
    outstandingCount: 18,
    outstandingAmount: 8689,
    draftCount: 6,
    draftAmount: 4820,
    unbilledCount: 16,
    unbilledAmount: 12000,
    pendingCount: 2,
    nightJobSummary: errorNight,
  });
  assert(tiles.length === 5, 'still capped at five with unhealthy nightjobs');
  assert(tiles.some((t) => t.id === 'nightjobs'), 'unhealthy nachttaken stay on the board');
  assert(tiles.some((t) => t.id === 'pending'), 'pending kept over outstanding when nightjobs need attention');
  assert(!tiles.some((t) => t.id === 'outstanding'), 'outstanding yields first when nightjobs need attention');
}

{
  const tiles = buildAttentionTiles({
    overdueCount: 2,
    overdueAmount: 100,
    outstandingCount: 0,
    outstandingAmount: 0,
    draftCount: 1,
    draftAmount: 50,
    unbilledCount: 0,
    unbilledAmount: 0,
    pendingCount: 0,
    nightJobSummary: okNight,
  });
  assert(
    tiles.map((t) => t.id).join(',') === 'overdue,draft,nightjobs',
    'nightjobs included when under five-tile budget',
  );
}

console.log('dashboardAttentionTiles.test.ts: ok');
