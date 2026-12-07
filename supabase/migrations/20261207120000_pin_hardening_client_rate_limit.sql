/*
  PIN hardening (security review items 7 + 8)

  1. Rate-limit PIN attempts by client_key (IP / client), not only per attempted PIN hash.
  2. Document that staff/booking PIN columns may store v1: SHA-256 hashes (lazy migrate in Edge).

  Apply in Supabase → SQL Editor (Youri). Then redeploy Edge functions staff-session + booker-session.
*/

ALTER TABLE pin_attempts
  ADD COLUMN IF NOT EXISTS client_key text;

-- Older rows keyed only by pin_hash: copy into client_key so indexes stay useful.
UPDATE pin_attempts
SET client_key = pin_hash
WHERE client_key IS NULL
  AND pin_hash IS NOT NULL
  AND pin_hash <> '';

CREATE INDEX IF NOT EXISTS idx_pin_attempts_client_key_created_at
  ON pin_attempts (client_key, created_at DESC);

COMMENT ON COLUMN pin_attempts.client_key IS
  'Rate-limit bucket: staff|booker + client IP (or unknown). Scanning distinct PINs must accumulate here.';

COMMENT ON COLUMN company_settings.staff_pin_code IS
  'Staff PIN: legacy plaintext digits, or v1:<sha256> hash written by the app / staff-session.';

COMMENT ON COLUMN tenants.booking_pin_code IS
  'Booking PIN: legacy plaintext digits, or v1:<sha256> hash written by the app / booker-session.';

COMMENT ON COLUMN external_customers.booking_pin_code IS
  'Booking PIN: legacy plaintext digits, or v1:<sha256> hash written by the app / booker-session.';

-- Optional check after deploy: count leftover plaintext PINs (do not SELECT the values in chat).
-- SELECT
--   (SELECT count(*) FROM company_settings WHERE staff_pin_code ~ '^[0-9]{4,8}$') AS staff_plaintext,
--   (SELECT count(*) FROM tenants WHERE booking_pin_code ~ '^[0-9]{4,8}$') AS tenant_plaintext,
--   (SELECT count(*) FROM external_customers WHERE booking_pin_code ~ '^[0-9]{4,8}$') AS external_plaintext;
