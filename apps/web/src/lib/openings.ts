import 'server-only';
import { ALL_OPEN, getMyOpenings, type Openings } from '@storage/api';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { currentUser } from './auth';

/** What the customer who is signed in gets to see of storage, selling and bills. */
export const myOpenings = cache(async (): Promise<Openings> => {
  const user = await currentUser();
  return user?.role === 'customer' ? getMyOpenings(user.supabase) : ALL_OPEN;
});

/** For pages about what is not open to everyone yet. */
export async function requireOpen(what: keyof Openings) {
  if (!(await myOpenings())[what]) redirect('/stuff');
}
