import { connection } from 'next/server';
import { getReturnWindowDays } from '@storage/api';
import { publicClient } from '@/lib/supabase/public';

/** The return period from Settings as "1 day" or "14 days"; null when returns are off or unknown. */
export async function returnPeriod(): Promise<string | null> {
  await connection();
  try {
    const days = await getReturnWindowDays(publicClient());
    return days === 0 ? null : days === 1 ? '1 day' : `${days} days`;
  } catch (e) {
    // The shop still works without this line; never show a period we are not sure of.
    console.error('return period', e);
    return null;
  }
}

export async function FooterReturns() {
  const period = await returnPeriod();
  return period ? <> Returns within {period} of collecting.</> : null;
}
