// We ask people before their things go to an AI service. What they answered is on their profile.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { Caller } from './auth.ts';
import { errorResponse } from './http.ts';

const OFF = 'AI is off. You can turn it on under Account.';

/**
 * Why this may not go to the AI, or null when it may. A customer who asks must have said yes, and so
 * must the owner. For our own staff at work, only a no from the owner counts.
 */
export async function aiRefused(
  db: SupabaseClient,
  caller: Caller,
  ownerId: string | null,
): Promise<Response | null> {
  const ids = [...new Set([caller.id, ownerId].filter((id): id is string => !!id))];
  const people = await db.from('profiles').select('id, ai_allowed').in('id', ids);
  if (people.error) throw new Error(people.error.message);
  const answer = (id: string) => people.data.find((p) => p.id === id)?.ai_allowed ?? null;
  if (caller.role !== 'customer')
    return ownerId && answer(ownerId) === false
      ? errorResponse('This customer said no to AI. Type it instead.', 403)
      : null;
  if (answer(caller.id) !== true) return errorResponse(OFF, 403);
  if (ownerId && answer(ownerId) !== true)
    return errorResponse('The owner has not turned AI on for their things.', 403);
  return null;
}
