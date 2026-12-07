import { supabase, supabaseUrl } from '../lib/supabase';

/** Staff JWT for Edge Function calls. Never fall back to the anon key. */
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
  if (!supabaseUrl) {
    throw new Error('Supabase URL ontbreekt');
  }
  const token = await getStaffAccessToken();
  return fetch(`${supabaseUrl}/functions/v1/${functionName}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
}
