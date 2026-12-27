// Every question to Claude costs money, so each person has a daily limit, except those an admin
// lifted it for.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

/** True when this person has used up today's. If the count fails it throws, rather than spend without a limit. */
export async function overAiLimit(
  db: SupabaseClient,
  personId: string,
  what: string,
  perDay: number,
): Promise<boolean> {
  const person = await db.from('profiles').select('ai_unlimited').eq('id', personId).single();
  if (person.error) throw new Error(person.error.message);
  if (person.data.ai_unlimited) return false;
  const hit = await db.rpc('hit_rate_limit', {
    p_key: `${what}:${personId}`,
    p_max: perDay,
    p_seconds: 86_400,
  });
  if (hit.error) throw new Error(hit.error.message);
  return hit.data === true;
}
