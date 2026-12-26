import 'server-only';
import { getHomePlan, mayChangeOwnPlaces } from '@storage/api';
import { cache } from 'react';
import { currentUser } from './auth';

/**
 * The plan of the customer who is signed in, and whether they can use more of it: not when an admin
 * switched their places off. Null for everyone else, and when it cannot be read: no page needs it.
 */
export const myHomePlan = cache(async () => {
  const user = await currentUser();
  if (user?.role !== 'customer') return null;
  const { supabase, profile } = user;
  try {
    const [plan, on] = await Promise.all([
      getHomePlan(supabase, profile.id),
      mayChangeOwnPlaces(supabase, profile.id),
    ]);
    return { plan, offer: on && !plan.unlimited };
  } catch (error) {
    console.error('Could not read the home plan', error);
    return null;
  }
});
