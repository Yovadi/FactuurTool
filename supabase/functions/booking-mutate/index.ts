import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/openGate.ts";
import { hoursBetween, ownsBooking, quoteMeetingBookingPrice } from "../_shared/bookingPrice.ts";

type BookerClaims = {
  customerId: string;
  customerType: "tenant" | "external";
};

type MutateBody = {
  action?: string;
  booking_id?: string;
  space_id?: string;
  booking_date?: string;
  start_time?: string;
  end_time?: string;
  notes?: string;
};

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function adminClient(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !key) throw new Error("missing service role");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function anonClient(authHeader: string): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!url || !anon) throw new Error("missing service role");
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authHeader } },
  });
}

async function requireBooker(req: Request): Promise<BookerClaims> {
  const authHeader = req.headers.get("Authorization") || "";
  const match = authHeader.match(/^Bearer\s+(\S+)/i);
  if (!match) {
    throw Object.assign(new Error("Niet ingelogd"), { status: 401 });
  }
  const jwt = match[1];
  // Pass JWT explicitly — more reliable than relying only on global Authorization headers.
  const { data, error } = await anonClient(authHeader).auth.getUser(jwt);
  if (error || !data.user) {
    throw Object.assign(new Error("Sessie verlopen. Log opnieuw in."), { status: 401 });
  }
  const meta = (data.user.app_metadata || {}) as Record<string, unknown>;
  const customerId = typeof meta.customer_id === "string" ? meta.customer_id : "";
  const customerType = meta.customer_type === "tenant" || meta.customer_type === "external"
    ? meta.customer_type
    : "";
  if (meta.app_role !== "booker" || !customerId || !customerType) {
    throw Object.assign(new Error("Geen boekingsrechten"), { status: 403 });
  }
  return { customerId, customerType };
}

function normalizeTime(value: string): string {
  return String(value || "").slice(0, 5);
}

function validateSchedule(body: MutateBody): {
  spaceId: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
} {
  const spaceId = String(body.space_id || "");
  const bookingDate = String(body.booking_date || "");
  const startTime = normalizeTime(String(body.start_time || ""));
  const endTime = normalizeTime(String(body.end_time || ""));
  if (!spaceId || !bookingDate || !/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) {
    throw Object.assign(new Error("Vul alle verplichte velden in"), { status: 400 });
  }
  if (endTime <= startTime) {
    throw Object.assign(new Error("Eindtijd moet na starttijd liggen"), { status: 400 });
  }
  if (hoursBetween(startTime, endTime) < 1) {
    throw Object.assign(new Error("Minimum boeking is 1 uur"), { status: 400 });
  }
  return { spaceId, bookingDate, startTime, endTime };
}

async function loadRoomAndDiscount(
  admin: SupabaseClient,
  spaceId: string,
  claims: BookerClaims,
) {
  const { data: room, error: roomError } = await admin
    .from("office_spaces")
    .select("id, hourly_rate, half_day_rate, full_day_rate, space_type")
    .eq("id", spaceId)
    .eq("space_type", "Meeting Room")
    .maybeSingle();
  if (roomError || !room) {
    throw Object.assign(new Error("Vergaderruimte niet gevonden"), { status: 400 });
  }

  let discountPercentage = 0;
  let vatRate = 21;
  if (claims.customerType === "tenant") {
    const { data } = await admin
      .from("tenants")
      .select("meeting_discount_percentage, vat_rate")
      .eq("id", claims.customerId)
      .maybeSingle();
    discountPercentage = Number(data?.meeting_discount_percentage) || 0;
    vatRate = data?.vat_rate ?? 21;
  } else {
    const { data } = await admin
      .from("external_customers")
      .select("meeting_discount_percentage, vat_rate")
      .eq("id", claims.customerId)
      .maybeSingle();
    discountPercentage = Number(data?.meeting_discount_percentage) || 0;
    vatRate = data?.vat_rate ?? 21;
  }

  return { room, discountPercentage, vatRate };
}

function pricedRow(
  schedule: { spaceId: string; bookingDate: string; startTime: string; endTime: string },
  claims: BookerClaims,
  room: { hourly_rate: number; half_day_rate?: number | null; full_day_rate?: number | null },
  discountPercentage: number,
  vatRate: number,
  notes?: string,
) {
  const quote = quoteMeetingBookingPrice({
    hourlyRate: Number(room.hourly_rate),
    halfDayRate: room.half_day_rate,
    fullDayRate: room.full_day_rate,
    totalHours: hoursBetween(schedule.startTime, schedule.endTime),
    discountPercentage,
    customerVatRate: vatRate,
  });

  return {
    space_id: schedule.spaceId,
    booking_date: schedule.bookingDate,
    start_time: schedule.startTime,
    end_time: schedule.endTime,
    booking_type: claims.customerType,
    tenant_id: claims.customerType === "tenant" ? claims.customerId : null,
    external_customer_id: claims.customerType === "external" ? claims.customerId : null,
    hourly_rate: quote.hourly,
    total_hours: quote.totalHours,
    total_amount: quote.finalAmount,
    discount_percentage: quote.discountPercentage,
    discount_amount: quote.discountAmount,
    rate_type: quote.rateType,
    applied_rate: quote.appliedRate,
    vat_rate: quote.vatRate,
    ...(notes !== undefined ? { notes } : {}),
    // Client-supplied money fields are ignored; DB trigger also overwrites these.
    // 0% VAT: amounts are grossed with 21% (alreadyEmbedded) before discount.
  };
}

async function createBooking(admin: SupabaseClient, claims: BookerClaims, body: MutateBody) {
  const schedule = validateSchedule(body);
  const { room, discountPercentage, vatRate } = await loadRoomAndDiscount(admin, schedule.spaceId, claims);
  const row = {
    ...pricedRow(schedule, claims, room, discountPercentage, vatRate, body.notes),
    status: "pending",
  };
  const { data, error } = await admin.from("meeting_room_bookings").insert(row).select("id, total_amount, discount_amount, rate_type, applied_rate").single();
  if (error) {
    const overlap = /al geboekt|overlap|exclusion/i.test(error.message || "");
    throw Object.assign(new Error(overlap ? "Dit tijdslot is al bezet" : "Boeking aanmaken mislukt"), {
      status: overlap ? 409 : 400,
      detail: error.message,
    });
  }
  return { booking: data };
}

async function updateBooking(admin: SupabaseClient, claims: BookerClaims, body: MutateBody) {
  const bookingId = String(body.booking_id || "");
  if (!bookingId) throw Object.assign(new Error("Boeking ontbreekt"), { status: 400 });
  const schedule = validateSchedule(body);

  const { data: existing, error: loadError } = await admin
    .from("meeting_room_bookings")
    .select("id, tenant_id, external_customer_id, status, booking_date, end_time")
    .eq("id", bookingId)
    .maybeSingle();
  if (loadError || !existing) {
    throw Object.assign(new Error("Boeking niet gevonden"), { status: 404 });
  }
  if (!ownsBooking(existing, claims.customerType, claims.customerId)) {
    throw Object.assign(new Error("Deze boeking kun je niet wijzigen"), { status: 403 });
  }
  if (existing.status !== "pending" && existing.status !== "confirmed") {
    throw Object.assign(new Error("Deze boeking kun je niet meer wijzigen"), { status: 400 });
  }

  const { room, discountPercentage, vatRate } = await loadRoomAndDiscount(admin, schedule.spaceId, claims);
  const row = pricedRow(schedule, claims, room, discountPercentage, vatRate, body.notes);

  const { data, error } = await admin
    .from("meeting_room_bookings")
    .update(row)
    .eq("id", bookingId)
    .in("status", ["pending", "confirmed"])
    .select("id, total_amount, discount_amount, rate_type, applied_rate");
  if (error) {
    const overlap = /al geboekt|overlap|exclusion/i.test(error.message || "");
    throw Object.assign(new Error(overlap ? "Dit tijdslot is al bezet" : "Boeking wijzigen mislukt"), {
      status: overlap ? 409 : 400,
    });
  }
  if (!data?.length) {
    throw Object.assign(new Error("Deze boeking kun je niet wijzigen"), { status: 403 });
  }
  return { booking: data[0] };
}

async function cancelBooking(admin: SupabaseClient, claims: BookerClaims, body: MutateBody) {
  const bookingId = String(body.booking_id || "");
  if (!bookingId) throw Object.assign(new Error("Boeking ontbreekt"), { status: 400 });

  const { data: existing, error: loadError } = await admin
    .from("meeting_room_bookings")
    .select("id, tenant_id, external_customer_id, status")
    .eq("id", bookingId)
    .maybeSingle();
  if (loadError || !existing) {
    throw Object.assign(new Error("Boeking niet gevonden"), { status: 404 });
  }
  if (!ownsBooking(existing, claims.customerType, claims.customerId)) {
    throw Object.assign(new Error("Deze boeking kun je niet annuleren"), { status: 403 });
  }
  if (existing.status !== "pending" && existing.status !== "confirmed") {
    throw Object.assign(new Error("Deze boeking kun je niet annuleren"), { status: 400 });
  }

  const { data, error } = await admin
    .from("meeting_room_bookings")
    .update({ status: "cancelled" })
    .eq("id", bookingId)
    .in("status", ["pending", "confirmed"])
    .select("id, status");
  if (error) {
    throw Object.assign(new Error("Annuleren mislukt"), { status: 400 });
  }
  if (!data?.length) {
    throw Object.assign(new Error("Deze boeking kun je niet annuleren"), { status: 403 });
  }
  return { booking: data[0] };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Alleen POST" });

  try {
    const body = (await req.json().catch(() => ({}))) as MutateBody;
    const claims = await requireBooker(req);
    const admin = adminClient();
    const action = String(body.action || "");

    let result: Record<string, unknown>;
    if (action === "create") result = await createBooking(admin, claims, body);
    else if (action === "update") result = await updateBooking(admin, claims, body);
    else if (action === "cancel") result = await cancelBooking(admin, claims, body);
    else return json(400, { error: "Onbekende actie" });

    return json(200, { ok: true, ...result });
  } catch (error) {
    const status = typeof (error as { status?: number })?.status === "number"
      ? (error as { status: number }).status
      : /missing service role/i.test(error instanceof Error ? error.message : "")
      ? 503
      : 500;
    const message = error instanceof Error ? error.message : "Er ging iets mis";
    const safe = status === 500 || status === 503
      ? (status === 503 ? "De boekingsservice is niet beschikbaar." : "Er ging iets mis")
      : message;
    return json(status, { error: safe });
  }
});
