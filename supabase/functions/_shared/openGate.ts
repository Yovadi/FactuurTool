import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { bookerProfile, pinAttemptBlocked, type GateProfile } from "../../../src/utils/accessGate.ts";
import {
  clientAttemptKey,
  clientIdFromHeaders,
  hashPinForStorage,
  pinsMatchStored,
} from "../../../src/utils/pinCrypto.ts";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const STAFF_EMAIL = "staff@hal5.internal";

type GateResult = {
  status: number;
  body: {
    error?: string;
    access_token?: string;
    refresh_token?: string;
    profile?: GateProfile;
  };
};

function adminClient(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !key) throw new Error("missing service role");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function signInClient(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!url || !anon) throw new Error("missing service role");
  return createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function failures(admin: SupabaseClient, clientKey: string): Promise<number> {
  const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { count, error } = await admin
    .from("pin_attempts")
    .select("id", { count: "exact", head: true })
    .eq("client_key", clientKey)
    .gte("created_at", since);
  if (error) return 0;
  return count || 0;
}

async function noteFailure(admin: SupabaseClient, clientKey: string) {
  await admin.from("pin_attempts").insert({
    client_key: clientKey,
    // Legacy column kept non-null for older rows / schemas.
    pin_hash: clientKey,
  });
}

async function clearFailures(admin: SupabaseClient, clientKey: string) {
  await admin.from("pin_attempts").delete().eq("client_key", clientKey);
}

async function findUserId(admin: SupabaseClient, email: string): Promise<string | null> {
  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const found = data.users.find((user) => user.email === email);
    if (found) return found.id;
    if (data.users.length < 200) return null;
  }
  return null;
}

async function signIn(email: string, password: string) {
  const signed = await signInClient().auth.signInWithPassword({ email, password });
  if (signed.error || !signed.data.session) throw signed.error || new Error("geen sessie");
  return signed.data.session;
}

async function markReady(admin: SupabaseClient, column: "staff_gate_ready" | "booking_gate_ready") {
  const { data } = await admin.from("company_settings").select("id").limit(1).maybeSingle();
  if (!data?.id) return;
  await admin.from("company_settings").update({ [column]: true }).eq("id", data.id);
}

async function ensureStaffSession(admin: SupabaseClient) {
  const { data: existing } = await admin
    .from("access_gate_secrets")
    .select("staff_password, auth_user_id")
    .eq("id", 1)
    .maybeSingle();
  let password = existing?.staff_password as string | undefined;
  let userId = existing?.auth_user_id as string | undefined;
  if (!password) {
    password = `${crypto.randomUUID()}${crypto.randomUUID()}`;
    const { error } = await admin.from("access_gate_secrets").insert({ id: 1, staff_password: password });
    if (error) throw error;
  }
  if (!userId) {
    const created = await admin.auth.admin.createUser({
      email: STAFF_EMAIL,
      password,
      email_confirm: true,
      app_metadata: { app_role: "staff" },
    });
    userId = created.data.user?.id;
    if (!userId) userId = await findUserId(admin, STAFF_EMAIL) || undefined;
    if (!userId) throw created.error || new Error("medewerker niet aangemaakt");
    if (created.error) {
      await admin.auth.admin.updateUserById(userId, { password, app_metadata: { app_role: "staff" } });
    }
    await admin.from("access_gate_secrets").update({ auth_user_id: userId }).eq("id", 1);
  }
  return signIn(STAFF_EMAIL, password);
}

async function ensureBookerSession(admin: SupabaseClient, customerId: string, customerType: "tenant" | "external") {
  const email = `booker-${customerId}@hal5.internal`;
  const { data: existing } = await admin
    .from("booker_credentials")
    .select("password, auth_user_id")
    .eq("customer_id", customerId)
    .maybeSingle();
  let password = existing?.password as string | undefined;
  let userId = existing?.auth_user_id as string | undefined;
  const metadata = { app_role: "booker", customer_id: customerId, customer_type: customerType };
  if (!password) {
    password = `${crypto.randomUUID()}${crypto.randomUUID()}`;
  }
  if (!userId) {
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: metadata,
    });
    userId = created.data.user?.id;
    if (!userId) userId = await findUserId(admin, email) || undefined;
    if (!userId) throw created.error || new Error("boeking niet aangemaakt");
    if (created.error) {
      await admin.auth.admin.updateUserById(userId, { password, app_metadata: metadata });
    }
    if (existing) {
      await admin.from("booker_credentials").update({ password, auth_user_id: userId, email }).eq("customer_id", customerId);
    } else {
      const { error } = await admin.from("booker_credentials").insert({
        customer_id: customerId,
        customer_type: customerType,
        email,
        password,
        auth_user_id: userId,
      });
      if (error) throw error;
    }
  }
  return signIn(email, password);
}

type BookerRow = {
  id: string;
  name?: string;
  company_name?: string;
  contact_name?: string;
  meeting_discount_percentage?: number;
  booking_pin_code?: string | null;
};

async function findBookerByPin(admin: SupabaseClient, pin: string): Promise<{ row: BookerRow; userType: "tenant" | "external"; match: "hash" | "plaintext" } | null> {
  const hashed = await hashPinForStorage("booker", pin);

  // Keep tenant-before-external order (legacy gate) across hash + plaintext rows,
  // so a partly migrated shared PIN does not prefer an upgraded external over a tenant.
  const { data: hashedTenants } = await admin
    .from("tenants")
    .select("id, name, company_name, meeting_discount_percentage, booking_pin_code")
    .eq("booking_pin_code", hashed)
    .limit(1);
  if (hashedTenants?.[0]?.id) {
    return { row: hashedTenants[0] as BookerRow, userType: "tenant", match: "hash" };
  }

  const { data: plainTenants } = await admin
    .from("tenants")
    .select("id, name, company_name, meeting_discount_percentage, booking_pin_code")
    .eq("booking_pin_code", pin)
    .neq("booking_pin_code", "")
    .limit(1);
  if (plainTenants?.[0]?.id) {
    const match = await pinsMatchStored("booker", pin, plainTenants[0].booking_pin_code);
    if (match === "plaintext") {
      return { row: plainTenants[0] as BookerRow, userType: "tenant", match: "plaintext" };
    }
  }

  const { data: hashedExternals } = await admin
    .from("external_customers")
    .select("id, company_name, contact_name, meeting_discount_percentage, booking_pin_code")
    .eq("booking_pin_code", hashed)
    .limit(1);
  if (hashedExternals?.[0]?.id) {
    return { row: hashedExternals[0] as BookerRow, userType: "external", match: "hash" };
  }

  const { data: plainExternals } = await admin
    .from("external_customers")
    .select("id, company_name, contact_name, meeting_discount_percentage, booking_pin_code")
    .eq("booking_pin_code", pin)
    .neq("booking_pin_code", "")
    .limit(1);
  if (plainExternals?.[0]?.id) {
    const match = await pinsMatchStored("booker", pin, plainExternals[0].booking_pin_code);
    if (match === "plaintext") {
      return { row: plainExternals[0] as BookerRow, userType: "external", match: "plaintext" };
    }
  }

  return null;
}

async function upgradeBookerPin(admin: SupabaseClient, userType: "tenant" | "external", id: string, pin: string) {
  const hashed = await hashPinForStorage("booker", pin);
  const table = userType === "tenant" ? "tenants" : "external_customers";
  await admin.from(table).update({ booking_pin_code: hashed }).eq("id", id);
}

export async function openStaffSession(pin: string, req?: Request): Promise<GateResult> {
  const admin = adminClient();
  const clientKey = clientAttemptKey("staff", req ? clientIdFromHeaders(req.headers) : "unknown");
  if (!/^\d{4,8}$/.test(pin)) return { status: 401, body: { error: "Onjuiste personeels-PIN" } };
  if (pinAttemptBlocked(await failures(admin, clientKey))) {
    return { status: 429, body: { error: "Te veel pogingen. Wacht een kwartier." } };
  }
  const { data: settings } = await admin
    .from("company_settings")
    .select("id, staff_pin_code")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const match = await pinsMatchStored("staff", pin, settings?.staff_pin_code);
  if (!match) {
    await noteFailure(admin, clientKey);
    return { status: 401, body: { error: "Onjuiste personeels-PIN" } };
  }
  if (match === "plaintext" && settings?.id) {
    const hashed = await hashPinForStorage("staff", pin);
    await admin.from("company_settings").update({ staff_pin_code: hashed }).eq("id", settings.id);
  }
  const session = await ensureStaffSession(admin);
  await clearFailures(admin, clientKey);
  await markReady(admin, "staff_gate_ready");
  return {
    status: 200,
    body: { access_token: session.access_token, refresh_token: session.refresh_token },
  };
}

export async function openBookerSession(pin: string, req?: Request): Promise<GateResult> {
  const admin = adminClient();
  const clientKey = clientAttemptKey("booker", req ? clientIdFromHeaders(req.headers) : "unknown");
  if (!/^\d{4,8}$/.test(pin)) return { status: 401, body: { error: "Ongeldige pincode" } };
  if (pinAttemptBlocked(await failures(admin, clientKey))) {
    return { status: 429, body: { error: "Te veel pogingen. Wacht een kwartier." } };
  }
  const found = await findBookerByPin(admin, pin);
  if (!found) {
    await noteFailure(admin, clientKey);
    return { status: 401, body: { error: "Ongeldige pincode" } };
  }
  if (found.match === "plaintext") {
    await upgradeBookerPin(admin, found.userType, found.row.id, pin);
  }
  const session = await ensureBookerSession(admin, found.row.id, found.userType);
  await clearFailures(admin, clientKey);
  await markReady(admin, "booking_gate_ready");
  return {
    status: 200,
    body: {
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      profile: bookerProfile({ ...found.row, userType: found.userType }),
    },
  };
}

export function gateResponse(result: GateResult): Response {
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function gateError(error: unknown): Response {
  const message = error instanceof Error ? error.message : "";
  const status = /missing service role/i.test(message) ? 503 : 500;
  return new Response(JSON.stringify({ error: "De controle is niet beschikbaar." }), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
