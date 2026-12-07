/*
  Booker booking privacy (security review items 6 + 14)

  What this does
  - Bookers can no longer SELECT every meeting_room_bookings row (ids, tenant ids, notes, prices).
  - Calendar occupancy goes through RPC meeting_room_booking_occupancy (space/date/times/status only).
  - Bookers still SELECT their own booking rows (list + edit/cancel).
  - Direct booker INSERT/UPDATE on bookings (and INSERT on patterns) is removed; mutations go via
    Edge Function booking-mutate with the service role.
  - Overlap trigger is SECURITY DEFINER so it still sees all rows after booker SELECT is own-only.

  How Youri applies this (Cursor web / browser)
  1. Open Supabase → SQL → New query.
  2. Paste this whole file and run it.
  3. Redeploy Edge Function booking-mutate (includes create_recurring).
  4. Deploy the booking page (Netlify public/booking.html) from the matching PR.

  Safe to re-run: uses DROP POLICY IF EXISTS / CREATE OR REPLACE.

  Filename note: version is 20261207120100 (not 120000) to avoid colliding with
  pin-hardening migration 20261207120000_pin_hardening_client_rate_limit.sql.
*/


CREATE OR REPLACE FUNCTION public.meeting_room_booking_occupancy(
  p_from date,
  p_to date,
  p_space_id uuid DEFAULT NULL,
  p_exclude_booking_id uuid DEFAULT NULL
)
RETURNS TABLE (
  space_id uuid,
  booking_date date,
  start_time time,
  end_time time,
  status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.app_role() IS DISTINCT FROM 'booker' AND public.app_role() IS DISTINCT FROM 'staff' THEN
    RAISE EXCEPTION 'Geen toegang tot bezetting';
  END IF;

  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN
    RAISE EXCEPTION 'Ongeldig datumbereik';
  END IF;

  -- Hard cap so a booker cannot pull the whole history in one call.
  IF (p_to - p_from) > 400 THEN
    RAISE EXCEPTION 'Datumbereik te groot (max 400 dagen)';
  END IF;

  RETURN QUERY
  SELECT
    b.space_id,
    b.booking_date,
    b.start_time,
    b.end_time,
    b.status
  FROM public.meeting_room_bookings b
  WHERE b.status IS DISTINCT FROM 'cancelled'
    AND b.booking_date >= p_from
    AND b.booking_date <= p_to
    AND (p_space_id IS NULL OR b.space_id = p_space_id)
    AND (p_exclude_booking_id IS NULL OR b.id <> p_exclude_booking_id);
END;
$$;

COMMENT ON FUNCTION public.meeting_room_booking_occupancy(date, date, uuid, uuid) IS
  'Occupancy-only slots for bookers/staff: no booking id, tenant id, external id, notes, or prices.';

REVOKE ALL ON FUNCTION public.meeting_room_booking_occupancy(date, date, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.meeting_room_booking_occupancy(date, date, uuid, uuid) TO authenticated;

-- Replace SELECT-all with own-rows only.
DROP POLICY IF EXISTS "Booker reads bookings" ON public.meeting_room_bookings;
DROP POLICY IF EXISTS "Booker reads own bookings" ON public.meeting_room_bookings;

CREATE POLICY "Booker reads own bookings"
  ON public.meeting_room_bookings
  FOR SELECT
  TO authenticated
  USING (
    public.app_role() = 'booker'
    AND (
      tenant_id = public.booker_customer_id()
      OR external_customer_id = public.booker_customer_id()
    )
  );

-- Mutations go through booking-mutate (service role); no direct booker writes.
DROP POLICY IF EXISTS "Booker inserts own booking" ON public.meeting_room_bookings;
DROP POLICY IF EXISTS "Booker updates own booking" ON public.meeting_room_bookings;
DROP POLICY IF EXISTS "Booker inserts own pattern" ON public.recurring_booking_patterns;

-- Overlap checks must see every non-cancelled booking, even when the invoker
-- (booker JWT) can only SELECT their own rows under RLS.
CREATE OR REPLACE FUNCTION public.prevent_meeting_room_overlap()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'cancelled' THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.meeting_room_bookings b
    WHERE b.space_id = NEW.space_id
      AND b.booking_date = NEW.booking_date
      AND b.status IS DISTINCT FROM 'cancelled'
      AND b.id IS DISTINCT FROM NEW.id
      AND NEW.start_time < b.end_time
      AND NEW.end_time > b.start_time
  ) THEN
    RAISE EXCEPTION 'Deze ruimte is al geboekt voor het gekozen tijdslot';
  END IF;

  RETURN NEW;
END;
$$;
