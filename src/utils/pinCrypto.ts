/** Deterministic PIN storage + client rate-limit helpers shared by Edge and the staff app. */

export const PIN_HASH_PREFIX = 'v1:';

const PIN_PLAINTEXT = /^\d{4,8}$/;

export function isPlaintextPin(value: string | null | undefined): boolean {
  return PIN_PLAINTEXT.test(String(value || '').trim());
}

export function isHashedPin(value: string | null | undefined): boolean {
  const text = String(value || '').trim();
  return text.startsWith(PIN_HASH_PREFIX) && text.length > PIN_HASH_PREFIX.length;
}

export function pinIsSet(value: string | null | undefined): boolean {
  const text = String(value || '').trim();
  return isPlaintextPin(text) || isHashedPin(text);
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Stable at-rest hash so Edge can look up booking PINs without scanning every row. */
export async function hashPinForStorage(scope: 'staff' | 'booker', pin: string): Promise<string> {
  const normalized = String(pin || '').trim();
  if (!isPlaintextPin(normalized)) {
    throw new Error('PIN moet 4 tot 8 cijfers zijn');
  }
  const hex = await sha256Hex(`FactuurTool:pin-v1:${scope}:${normalized}`);
  return `${PIN_HASH_PREFIX}${hex}`;
}

export async function pinsMatchStored(
  scope: 'staff' | 'booker',
  pin: string,
  stored: string | null | undefined,
): Promise<'hash' | 'plaintext' | false> {
  const expected = String(stored || '').trim();
  if (!expected) return false;
  const normalized = String(pin || '').trim();
  if (!isPlaintextPin(normalized)) return false;
  if (isHashedPin(expected)) {
    const hashed = await hashPinForStorage(scope, normalized);
    return hashed === expected ? 'hash' : false;
  }
  if (isPlaintextPin(expected) && expected === normalized) return 'plaintext';
  return false;
}

/**
 * Map a form PIN field to a DB write.
 * - New digits → hashed value
 * - Empty + clearRequested → null
 * - Empty + existing set → omit (undefined) so updates do not wipe the PIN
 * - Empty + no existing → null
 */
export async function resolvePinWrite(
  scope: 'staff' | 'booker',
  input: string | null | undefined,
  existing: string | null | undefined,
  clearRequested = false,
): Promise<string | null | undefined> {
  if (clearRequested) return null;
  const text = String(input || '').trim();
  if (!text) {
    if (pinIsSet(existing)) return undefined;
    return null;
  }
  if (isHashedPin(text)) return text;
  return hashPinForStorage(scope, text);
}

export function clientAttemptKey(scope: 'staff' | 'booker', clientId: string): string {
  const id = String(clientId || '').trim() || 'unknown';
  return `${scope}:${id}`;
}

/**
 * Prefer platform-set client IPs. Do not trust the first X-Forwarded-For hop
 * (clients can spoof it). Use CF / X-Real-IP first; otherwise the last XFF hop
 * that the edge/proxy appended.
 */
export function clientIdFromHeaders(headers: Headers): string {
  const platform = headers.get('cf-connecting-ip')?.trim()
    || headers.get('true-client-ip')?.trim()
    || headers.get('x-real-ip')?.trim();
  if (platform) return platform;

  const hops = (headers.get('x-forwarded-for') || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (hops.length > 0) return hops[hops.length - 1];
  return 'unknown';
}
