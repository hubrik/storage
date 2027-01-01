import 'server-only';
import { whichAreMine } from '@storage/api';
import { currentUser } from './auth';

/** Which of these things in the shop belong to whoever is looking. None when signed out. */
export async function mineAmong(ids: string[]): Promise<Set<string>> {
  const user = await currentUser();
  return user ? whichAreMine(user.supabase, user.profile.id, ids) : new Set();
}
