// A basic brake on public endpoints: a fixed window per caller IP, counted in Postgres.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { errorResponse } from './http.ts';

/**
 * The caller's address. Hosted Supabase runs behind Cloudflare, which sets cf-connecting-ip and
 * overwrites any value the client sends; x-forwarded-for's first entry can be set by the client,
 * so it is only the fallback (the local stack, and the integration tests).
 */
export function clientIp(req: Request): string {
  return (
    req.headers.get('cf-connecting-ip')?.trim() ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown'
  );
}

/** A 429 response when the caller is over the limit, otherwise null. Fails open if the count fails. */
export async function rateLimit(
  db: SupabaseClient,
  req: Request,
  bucket: string,
  max: number,
  seconds: number,
  /** Who is counted, when their address does not say. */
  who = clientIp(req),
): Promise<Response | null> {
  const { data, error } = await db.rpc('hit_rate_limit', {
    p_key: `${bucket}:${who}`,
    p_max: max,
    p_seconds: seconds,
  });
  if (error) {
    console.error('rate limit', error.message);
    return null;
  }
  return data === true
    ? errorResponse('Too many requests. Wait a few minutes and try again.', 429)
    : null;
}
