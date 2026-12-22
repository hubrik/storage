import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { requireEnv } from './http.ts';

export type Caller = { id: string; role: 'customer' | 'staff' | 'driver' | 'admin' };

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

/** Verify the caller's access token and load their role. Returns null if not signed in. */
export async function getCaller(req: Request, admin: SupabaseClient): Promise<Caller | null> {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data, error } = await admin.auth.getClaims(token);
  const id = data?.claims?.sub;
  if (error || !id) return null;
  const { data: profile } = await admin.from('profiles').select('role').eq('id', id).maybeSingle();
  if (!profile) return null;
  return { id, role: profile.role };
}

/** True when the request carries the service key (scheduled jobs and tests). */
export function hasServiceKey(req: Request): boolean {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  return !!token && serviceKeys().includes(token);
}
