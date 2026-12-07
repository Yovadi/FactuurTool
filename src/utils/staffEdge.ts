import { supabase, supabaseAnonKey, supabaseUrl } from '../lib/supabase';

/** Staff JWT for Edge Function calls. Never fall back to the anon key as Authorization. */
export async function getStaffAccessToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (error || !token) {
    throw new Error('Sessie verlopen. Log opnieuw in met de personeels-PIN.');
  }
  return token;
}

export async function staffEdgeFetch(
  functionName: string,
  body: Record<string, unknown>
): Promise<Response> {
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Supabase URL of anon key ontbreekt');
  }
  const token = await getStaffAccessToken();
  return fetch(`${supabaseUrl}/functions/v1/${functionName}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // Gateway project key (anon) + staff user JWT — both required by Supabase Edge.
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
}
