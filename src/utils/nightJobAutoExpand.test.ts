import { shouldAutoExpandNightJobs } from './nightJobAutoExpand';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

assert(
  shouldAutoExpandNightJobs({
    isActive: true,
    pendingFreshExpand: true,
    fetchGeneration: 5,
    baselineGeneration: 5,
    userCollapsed: false,
    health: 'error',
  }) === false,
  'cached generation must not auto-expand',
);

assert(
  shouldAutoExpandNightJobs({
    isActive: true,
    pendingFreshExpand: true,
    fetchGeneration: 6,
    baselineGeneration: 5,
    userCollapsed: false,
    health: 'error',
  }) === true,
  'fresh error fetch after activate auto-expands',
);

assert(
  shouldAutoExpandNightJobs({
    isActive: true,
    pendingFreshExpand: true,
    fetchGeneration: 6,
    baselineGeneration: 5,
    userCollapsed: false,
    health: 'stale',
  }) === true,
  'fresh stale fetch after activate auto-expands',
);

assert(
  shouldAutoExpandNightJobs({
    isActive: true,
    pendingFreshExpand: true,
    fetchGeneration: 6,
    baselineGeneration: 5,
    userCollapsed: false,
    health: 'ok',
  }) === false,
  'fresh ok fetch does not auto-expand',
);

assert(
  shouldAutoExpandNightJobs({
    isActive: true,
    pendingFreshExpand: false,
    fetchGeneration: 7,
    baselineGeneration: 5,
    userCollapsed: false,
    health: 'error',
  }) === false,
  'later polls after first fresh fetch do not re-expand',
);

assert(
  shouldAutoExpandNightJobs({
    isActive: true,
    pendingFreshExpand: true,
    fetchGeneration: 6,
    baselineGeneration: 5,
    userCollapsed: true,
    health: 'error',
  }) === false,
  'user collapse wins',
);

console.log('nightJobAutoExpand.test.ts: ok');
