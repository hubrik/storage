// We ask people before their things go to an AI service. Their choices are on their profile.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { Caller } from './auth.ts';
import { errorResponse } from './http.ts';

const OFF = 'AI is off. You can turn it on under Account.';

/**
 * Why this may not go to the AI, or null when it may. A customer who asks must have said yes, and so
 * must the owner. For our own staff at work, the owner must have said yes to that (`ai_team`), so
 * nothing goes while nobody knows whose things these are.
 */
export async function aiRefused(
  db: SupabaseClient,
  caller: Caller,
  ownerId: string | null,
): Promise<Response | null> {
  const ids = [...new Set([caller.id, ownerId].filter((id): id is string => !!id))];
  const people = await db.from('profiles').select('id, ai_allowed, ai_team').in('id', ids);
  if (people.error) throw new Error(people.error.message);
  const choices = (id: string) => people.data.find((p) => p.id === id);
  if (caller.role !== 'customer') {
    if (!ownerId) return errorResponse('Say whose things these are first, or type the names.', 403);
    return choices(ownerId)?.ai_team === true
      ? null
      : errorResponse('This customer has not said yes to AI. Type it instead.', 403);
  }
  if (choices(caller.id)?.ai_allowed !== true) return errorResponse(OFF, 403);
  if (ownerId && choices(ownerId)?.ai_allowed !== true)
    return errorResponse('The owner has not turned AI on for their things.', 403);
  return null;
}
