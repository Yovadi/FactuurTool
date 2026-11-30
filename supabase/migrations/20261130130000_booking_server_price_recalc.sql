/*
  M5 — Server-side meeting-room booking price.

  Client-supplied total_amount / discount / rates are ignored on insert and on
  schedule changes. Amounts are recalculated from office_spaces rates and the
  booker's meeting_discount_percentage (staff may override the percentage).

  For 0% VAT customers, exclusive rates are grossed with 21% before discount
  (same as staff UI / amountWithEmbeddedVat). Stored vat_rate stays 0 so
  invoicing treats the amount as alreadyEmbedded.

  Cancel / status-only updates keep the stored price fields.

  Ownership for public create/edit/cancel is enforced by the booking-mutate
  Edge Function (JWT booker claims). Full DB ownership RLS still lands with
  20261118020000_close_anon_access.sql when Youri closes anon access.
*/

CREATE OR REPLACE FUNCTION public.app_role()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(auth.jwt() -> 'app_metadata' ->> 'app_role', '');
$$;

CREATE OR REPLACE FUNCTION public.booker_customer_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT nullif(auth.jwt() -> 'app_metadata' ->> 'customer_id', '')::uuid;
$$;

GRANT EXECUTE ON FUNCTION public.app_role() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.booker_customer_id() TO anon, authenticated;

-- Replace any earlier 5-arg signature from a partial paste.
DROP FUNCTION IF EXISTS public.quote_meeting_booking_price(numeric, numeric, numeric, numeric, numeric);

CREATE OR REPLACE FUNCTION public.quote_meeting_booking_price(
  p_hourly numeric,
  p_half_day numeric,
  p_full_day numeric,
  p_total_hours numeric,
  p_discount_percentage numeric,
  p_vat_rate numeric DEFAULT 21
)
RETURNS TABLE (
  rate_type text,
  applied_rate numeric,
  hourly_rate numeric,
  total_hours numeric,
  discount_percentage numeric,
  discount_amount numeric,
  total_amount numeric,
  vat_rate numeric
)
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_hourly numeric := coalesce(p_hourly, 0);
  v_hours numeric := round(coalesce(p_total_hours, 0)::numeric, 2);
  v_discount_pct numeric := greatest(0, least(100, coalesce(p_discount_percentage, 0)));
  v_vat numeric := coalesce(p_vat_rate, 21);
  v_rate_type text;
  v_applied numeric;
  v_subtotal numeric;
  v_discount_amt numeric;
BEGIN
  IF v_hourly <= 0 THEN
    RAISE EXCEPTION 'Voor deze zaal is geen tarief ingesteld';
  END IF;
  IF v_hours < 1 THEN
    RAISE EXCEPTION 'Minimum boeking is 1 uur';
  END IF;

  IF v_hours >= 8 THEN
    v_rate_type := 'full_day';
    v_applied := CASE WHEN coalesce(p_full_day, 0) > 0 THEN p_full_day ELSE v_hourly * 8 END;
    v_subtotal := v_applied;
  ELSIF v_hours >= 4 THEN
    v_rate_type := 'half_day';
    v_applied := CASE WHEN coalesce(p_half_day, 0) > 0 THEN p_half_day ELSE v_hourly * 4 END;
    v_subtotal := v_applied;
  ELSE
    v_rate_type := 'hourly';
    v_applied := v_hourly;
    v_subtotal := round((v_hours * v_hourly)::numeric, 2);
  END IF;

  v_applied := round(v_applied::numeric, 2);
  v_subtotal := round(v_subtotal::numeric, 2);

  -- amountWithEmbeddedVat: only 0% customers get 21% inside the stored price.
  IF v_vat = 0 THEN
    v_applied := round((v_applied * 1.21)::numeric, 2);
    v_subtotal := round((v_subtotal * 1.21)::numeric, 2);
  END IF;

  v_discount_amt := round((v_subtotal * v_discount_pct / 100)::numeric, 2);

  rate_type := v_rate_type;
  applied_rate := v_applied;
  -- Staff stores hourly_rate as the billed applied rate.
  hourly_rate := v_applied;
  total_hours := v_hours;
  discount_percentage := v_discount_pct;
  discount_amount := v_discount_amt;
  total_amount := round((v_subtotal - v_discount_amt)::numeric, 2);
  vat_rate := v_vat;
  RETURN NEXT;
END;
$$;

GRANT EXECUTE ON FUNCTION public.quote_meeting_booking_price(numeric, numeric, numeric, numeric, numeric, numeric)
  TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.recalculate_meeting_booking_price()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hourly numeric;
  v_half numeric;
  v_full numeric;
  v_hours numeric;
  v_discount_pct numeric := 0;
  v_customer_vat numeric := 21;
  v_billing_vat numeric := 21;
  v_quote record;
  v_role text := public.app_role();
BEGIN
  -- Non-schedule updates: keep stored money fields (blocks amount tampering).
  -- Staff may still change discount_percentage alone; that falls through and recalculates.
  IF TG_OP = 'UPDATE'
     AND NEW.space_id IS NOT DISTINCT FROM OLD.space_id
     AND NEW.booking_date IS NOT DISTINCT FROM OLD.booking_date
     AND NEW.start_time IS NOT DISTINCT FROM OLD.start_time
     AND NEW.end_time IS NOT DISTINCT FROM OLD.end_time
     AND NEW.tenant_id IS NOT DISTINCT FROM OLD.tenant_id
     AND NEW.external_customer_id IS NOT DISTINCT FROM OLD.external_customer_id
     AND NOT (
       v_role = 'staff'
       AND NEW.discount_percentage IS DISTINCT FROM OLD.discount_percentage
     )
  THEN
    NEW.hourly_rate := OLD.hourly_rate;
    NEW.total_hours := OLD.total_hours;
    NEW.total_amount := OLD.total_amount;
    NEW.discount_percentage := OLD.discount_percentage;
    NEW.discount_amount := OLD.discount_amount;
    NEW.rate_type := OLD.rate_type;
    NEW.applied_rate := OLD.applied_rate;
    IF NEW.vat_rate IS NULL THEN
      NEW.vat_rate := OLD.vat_rate;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.end_time <= NEW.start_time THEN
    RAISE EXCEPTION 'Eindtijd moet na starttijd liggen';
  END IF;

  SELECT s.hourly_rate, s.half_day_rate, s.full_day_rate
  INTO v_hourly, v_half, v_full
  FROM office_spaces s
  WHERE s.id = NEW.space_id
    AND s.space_type = 'Meeting Room';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vergaderruimte niet gevonden';
  END IF;

  v_hours := extract(epoch FROM (NEW.end_time - NEW.start_time)) / 3600.0;

  IF NEW.tenant_id IS NOT NULL THEN
    SELECT coalesce(t.meeting_discount_percentage, 0), coalesce(t.vat_rate, 21)
    INTO v_discount_pct, v_customer_vat
    FROM tenants t
    WHERE t.id = NEW.tenant_id;
  ELSIF NEW.external_customer_id IS NOT NULL THEN
    SELECT coalesce(c.meeting_discount_percentage, 0), coalesce(c.vat_rate, 21)
    INTO v_discount_pct, v_customer_vat
    FROM external_customers c
    WHERE c.id = NEW.external_customer_id;
  END IF;

  -- Staff may set an explicit discount percentage for this booking.
  IF v_role = 'staff' AND NEW.discount_percentage IS NOT NULL THEN
    v_discount_pct := NEW.discount_percentage;
  END IF;

  v_billing_vat := v_customer_vat;
  IF v_role = 'staff' AND NEW.vat_rate IS NOT NULL THEN
    v_billing_vat := NEW.vat_rate;
  END IF;

  SELECT * INTO v_quote
  FROM public.quote_meeting_booking_price(
    v_hourly,
    v_half,
    v_full,
    v_hours,
    v_discount_pct,
    v_billing_vat
  );

  NEW.hourly_rate := v_quote.hourly_rate;
  NEW.total_hours := v_quote.total_hours;
  NEW.rate_type := v_quote.rate_type;
  NEW.applied_rate := v_quote.applied_rate;
  NEW.discount_percentage := v_quote.discount_percentage;
  NEW.discount_amount := v_quote.discount_amount;
  NEW.total_amount := v_quote.total_amount;
  NEW.vat_rate := v_quote.vat_rate;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_recalculate_meeting_booking_price ON meeting_room_bookings;
CREATE TRIGGER trg_recalculate_meeting_booking_price
  BEFORE INSERT OR UPDATE ON meeting_room_bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.recalculate_meeting_booking_price();
