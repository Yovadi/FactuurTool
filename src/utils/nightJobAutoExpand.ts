/**
 * Decide whether NightJobStatusPanel should auto-expand after a fresh fetch
 * that completed after Overzicht became active again.
 */
export function shouldAutoExpandNightJobs(input: {
  isActive: boolean;
  pendingFreshExpand: boolean;
  fetchGeneration: number;
  baselineGeneration: number;
  userCollapsed: boolean;
  health: string | null | undefined;
}): boolean {
  if (!input.isActive || !input.pendingFreshExpand) return false;
  if (input.fetchGeneration <= input.baselineGeneration) return false;
  if (input.userCollapsed) return false;
  return input.health === 'error' || input.health === 'stale';
}
