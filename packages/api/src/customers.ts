// Customers in the back office. Staff read everyone; only admins change someone.
import type { ItemStatus } from '@storage/core';
import { z } from 'zod';
import { emailSchema } from './auth';
import { invoke } from './billing';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

function fail(error: { message: string; code?: string; hint?: string | null }): never {
  throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

/** Things that are at a site now. */
const HERE: ItemStatus[] = ['stored', 'for_sale', 'sold', 'return_requested', 'ready'];

const customerRowSchema = z.object({
  id: z.uuid(),
  full_name: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  created_at: z.string(),
  things: z.array(z.object({ count: z.number().int() })).transform((t) => t[0]?.count ?? 0),
});
export type CustomerRow = z.infer<typeof customerRowSchema>;

const CUSTOMER_COLUMNS =
  'id, full_name, email, phone, created_at, things:items!items_owner_id_fkey(count)';

export const customersQuerySchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  page: z.coerce.number().int().min(1).default(1).catch(1),
});

/** Customers by name, without deleted accounts. Every word has to be in the name, email or phone. */
export async function listCustomers(
  db: StorageClient,
  query: z.input<typeof customersQuerySchema> = {},
) {
  const { q, page } = customersQuerySchema.parse(query);
  const pageSize = 50;
  let req = db
    .from('profiles')
    .select(CUSTOMER_COLUMNS, { count: 'exact' })
    .eq('role', 'customer')
    .is('deleted_at', null)
    .in('things.status', HERE)
    .order('full_name')
    .order('id')
    .range((page - 1) * pageSize, page * pageSize - 1);
  for (const word of (q ?? '').split(/\s+/)) {
    const w = word.replace(/[%_,()"\\]/g, '');
    if (w) req = req.or(`full_name.ilike.%${w}%,email.ilike.%${w}%,phone.ilike.%${w}%`);
  }
  const { data, error, count } = await req;
  // PGRST103: a page past the end.
  if (error && error.code !== 'PGRST103') fail(error);
  return { rows: z.array(customerRowSchema).parse(data ?? []), total: count ?? 0, page, pageSize };
}

/** One customer, or null when there is none or the account was deleted. */
export async function getCustomer(db: StorageClient, id: string): Promise<CustomerRow | null> {
  const { data, error } = await db
    .from('profiles')
    .select(CUSTOMER_COLUMNS)
    .eq('id', id)
    .eq('role', 'customer')
    .is('deleted_at', null)
    .in('things.status', HERE)
    .maybeSingle();
  if (error) fail(error);
  return data ? customerRowSchema.parse(data) : null;
}

const customerPickupSchema = z.object({
  id: z.uuid(),
  pickup_date: z.string(),
  address: z.string(),
  status: z.enum(['booked', 'collected', 'cancelled']),
});

/** Their latest pickups, newest first. */
export async function listCustomerPickups(db: StorageClient, customerId: string, limit = 10) {
  const { data, error } = await db
    .from('pickups')
    .select('id, pickup_date, address, status')
    .eq('customer_id', customerId)
    .order('pickup_date', { ascending: false })
    .limit(limit);
  if (error) fail(error);
  return z.array(customerPickupSchema).parse(data);
}

/** Admins: the customer signs in with this email from now on. The old one stays as an extra. */
export async function changeCustomerEmail(db: StorageClient, customerId: string, email: string) {
  await invoke(db, 'change-main-email', {
    customer_id: customerId,
    email: emailSchema.parse(email),
  });
}

/** Admins: takes an extra email off a customer's account. */
export async function removeCustomerEmail(db: StorageClient, customerId: string, email: string) {
  const { error } = await db.rpc('remove_customer_email', {
    p_customer_id: customerId,
    p_email: email,
  });
  if (error) fail(error);
}
