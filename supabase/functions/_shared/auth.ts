import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { requireEnv } from './http.ts';

export type Caller = {
  id: string;
  role: 'customer' | 'staff' | 'driver' | 'admin';
  /** The sites a team member works at: every one for an admin, none for a customer. */
  siteIds: string[];
  /** Asked by an AI that a customer connected, not by the person. */
  viaAi: boolean;
};

/**
 * Every form the service key takes in this runtime: the new secret key (named differently
 * locally and when hosted, sometimes as a JSON map) and the legacy service-role JWT.
 */
export function serviceKeys(): string[] {
  const keys = [
    Deno.env.get('SUPABASE_SECRET_KEY'),
    Deno.env.get('SUPABASE_INTERNAL_SECRET_KEY'),
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  ];
  const map = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (map) {
    try {
      keys.push(...Object.values(JSON.parse(map) as Record<string, string>));
    } catch {
      // Not JSON: ignore.
    }
  }
  return keys.filter((k): k is string => !!k);
}

/** A client with full rights. Only for edge functions; never shipped to an app. */
export function adminClient(): SupabaseClient {
  const key = serviceKeys()[0] ?? requireEnv('SUPABASE_SERVICE_ROLE_KEY');
  return createClient(requireEnv('SUPABASE_URL'), key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Verify the caller's access token and load what they may do. Returns null if not signed in, which a
 * team member is not until they pass their second sign-in step, and an AI is not once the customer
 * disconnected it or no longer has the plan.
 */
export async function getCaller(req: Request, admin: SupabaseClient): Promise<Caller | null> {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data, error } = await admin.auth.getClaims(token);
  const id = data?.claims?.sub;
  if (error || !id) return null;
  const viaAi = data.claims.client_id !== undefined;
  if (viaAi) {
    const ai = await admin.rpc('ai_access', { p_user: id, p_session: data.claims.session_id });
    if (ai.error) throw new Error(ai.error.message);
    if (ai.data !== 'ok') return null;
  }
  const access = await admin.rpc('caller_access', { p_user: id, p_aal: data.claims.aal ?? '' });
  if (access.error) throw new Error(access.error.message);
  const found = access.data as {
    role: Caller['role'];
    second_step: string;
    site_ids: string[];
  } | null;
  if (!found || found.second_step === 'enter' || found.second_step === 'set_up') return null;
  return { id, role: found.role, siteIds: found.site_ids, viaAi };
}

/** True when the request carries the service key (scheduled jobs and tests). */
export function hasServiceKey(req: Request): boolean {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  return !!token && serviceKeys().includes(token);
}
