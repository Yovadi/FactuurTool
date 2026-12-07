import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "./openGate.ts";

export { corsHeaders };

export function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function adminClient(): SupabaseClient {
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

/** Require a staff JWT (app_metadata.app_role === "staff"). */
export async function requireStaff(req: Request): Promise<void> {
  const authHeader = req.headers.get("Authorization") || "";
  const match = authHeader.match(/^Bearer\s+(\S+)/i);
  if (!match) {
    throw Object.assign(new Error("Niet ingelogd"), { status: 401 });
  }
  const jwt = match[1];
  const { data, error } = await anonClient(authHeader).auth.getUser(jwt);
  if (error || !data.user) {
    throw Object.assign(new Error("Sessie verlopen. Log opnieuw in."), { status: 401 });
  }
  const meta = (data.user.app_metadata || {}) as Record<string, unknown>;
  if (meta.app_role !== "staff") {
    throw Object.assign(new Error("Geen medewerkerrechten"), { status: 403 });
  }
}

export function statusOf(error: unknown, fallback = 500): number {
  if (error && typeof error === "object" && "status" in error) {
    const status = Number((error as { status?: unknown }).status);
    if (Number.isFinite(status) && status >= 400 && status < 600) return status;
  }
  return fallback;
}

export type CompanyIntegrationSettings = {
  smtp_host: string | null;
  smtp_port: number | null;
  smtp_user: string | null;
  smtp_password: string | null;
  smtp_from_name: string | null;
  smtp_from_email: string | null;
  graph_tenant_id: string | null;
  graph_client_id: string | null;
  graph_client_secret: string | null;
  graph_from_email: string | null;
  graph_from_name: string | null;
  resend_api_key: string | null;
  resend_from_email: string | null;
  resend_from_name: string | null;
  onedrive_folder_path: string | null;
  onedrive_user_email: string | null;
  openai_api_key: string | null;
};

const SETTINGS_COLUMNS =
  "smtp_host, smtp_port, smtp_user, smtp_password, smtp_from_name, smtp_from_email, " +
  "graph_tenant_id, graph_client_id, graph_client_secret, graph_from_email, graph_from_name, " +
  "resend_api_key, resend_from_email, resend_from_name, " +
  "onedrive_folder_path, onedrive_user_email, openai_api_key";

/** Load integration secrets server-side (service role). Env vars override empty DB fields. */
export async function loadIntegrationSettings(): Promise<CompanyIntegrationSettings> {
  const admin = adminClient();
  const { data, error } = await admin
    .from("company_settings")
    .select(SETTINGS_COLUMNS)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;

  const row = (data || {}) as Partial<CompanyIntegrationSettings>;
  const env = (key: string) => Deno.env.get(key) || "";

  return {
    smtp_host: row.smtp_host || env("SMTP_HOST") || null,
    smtp_port: row.smtp_port ?? (env("SMTP_PORT") ? Number(env("SMTP_PORT")) : null),
    smtp_user: row.smtp_user || env("SMTP_USER") || null,
    smtp_password: row.smtp_password || env("SMTP_PASSWORD") || null,
    smtp_from_name: row.smtp_from_name || env("SMTP_FROM_NAME") || null,
    smtp_from_email: row.smtp_from_email || env("SMTP_FROM_EMAIL") || null,
    graph_tenant_id: row.graph_tenant_id || env("GRAPH_TENANT_ID") || null,
    graph_client_id: row.graph_client_id || env("GRAPH_CLIENT_ID") || null,
    graph_client_secret: row.graph_client_secret || env("GRAPH_CLIENT_SECRET") || null,
    graph_from_email: row.graph_from_email || env("GRAPH_FROM_EMAIL") || null,
    graph_from_name: row.graph_from_name || env("GRAPH_FROM_NAME") || null,
    resend_api_key: row.resend_api_key || env("RESEND_API_KEY") || null,
    resend_from_email: row.resend_from_email || env("RESEND_FROM_EMAIL") || null,
    resend_from_name: row.resend_from_name || env("RESEND_FROM_NAME") || null,
    onedrive_folder_path: row.onedrive_folder_path || env("ONEDRIVE_FOLDER_PATH") || null,
    onedrive_user_email: row.onedrive_user_email || env("ONEDRIVE_USER_EMAIL") || null,
    openai_api_key: row.openai_api_key || env("OPENAI_API_KEY") || null,
  };
}
