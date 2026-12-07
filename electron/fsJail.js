const path = require('path');

/**
 * Normalize an absolute path for containment checks.
 * On Windows, compare case-insensitively.
 */
function normalizePathForCompare(inputPath) {
  const resolved = path.resolve(String(inputPath));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * True when candidate is the root itself or a path strictly under root.
 * Rejects sibling prefix tricks (e.g. /invoices vs /invoices-evil).
 */
function isPathInsideRoot(candidatePath, rootPath) {
  if (!candidatePath || !rootPath) return false;

  const candidate = normalizePathForCompare(candidatePath);
  const root = normalizePathForCompare(rootPath);

  if (candidate === root) return true;

  const rootPrefix = root.endsWith(path.sep) ? root : root + path.sep;
  return candidate.startsWith(rootPrefix);
}

/**
 * Resolve candidate and require it to stay inside root.
 * @returns {{ ok: true, path: string } | { ok: false, error: string }}
 */
function assertPathInsideRoot(candidatePath, rootPath, label = 'Pad') {
  if (!rootPath || typeof rootPath !== 'string') {
    return { ok: false, error: 'Geen facturenmap geconfigureerd' };
  }

  if (!candidatePath || typeof candidatePath !== 'string') {
    return { ok: false, error: `${label} is verplicht` };
  }

  const resolved = path.resolve(candidatePath);
  if (!isPathInsideRoot(resolved, rootPath)) {
    return { ok: false, error: `${label} ligt buiten de geconfigureerde facturenmap` };
  }

  return { ok: true, path: resolved };
}

/**
 * Require candidate to equal the configured root (not a nested path).
 */
function assertPathEqualsRoot(candidatePath, rootPath, label = 'Rootpad') {
  if (!rootPath || typeof rootPath !== 'string') {
    return { ok: false, error: 'Geen facturenmap geconfigureerd' };
  }

  if (!candidatePath || typeof candidatePath !== 'string') {
    return { ok: false, error: `${label} is verplicht` };
  }

  const resolved = path.resolve(candidatePath);
  if (normalizePathForCompare(resolved) !== normalizePathForCompare(rootPath)) {
    return { ok: false, error: `${label} komt niet overeen met de geconfigureerde facturenmap` };
  }

  return { ok: true, path: resolved };
}

module.exports = {
  normalizePathForCompare,
  isPathInsideRoot,
  assertPathInsideRoot,
  assertPathEqualsRoot,
};
