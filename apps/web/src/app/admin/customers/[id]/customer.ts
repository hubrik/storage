import { getCustomer, logCustomerOpened } from '@storage/api';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { z } from 'zod';
import { requireTeam } from '@/lib/auth';

/** The customer in the address. The layout and the page both ask, and it is read once. */
export const loadCustomer = cache(async (param: string) => {
  const { supabase, role } = await requireTeam();
  const id = z.uuid().safeParse(param);
  const customer = id.success ? await getCustomer(supabase, id.data) : null;
  if (!customer) notFound();
  await logCustomerOpened(supabase, customer.id);
  return { supabase, role, customer };
});
