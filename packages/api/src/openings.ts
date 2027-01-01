import { z } from 'zod';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

const openingsSchema = z.object({
  /** Our storage: pickups, drop-offs and deliveries. */
  storage: z.boolean(),
  /** Selling their things, and the shop in their menu. */
  selling: z.boolean(),
  /** Bills, payments and what they earn. */
  money: z.boolean(),
});
export type Openings = z.infer<typeof openingsSchema>;

/** When it cannot be read, nothing goes missing for someone who uses it. */
export const ALL_OPEN: Openings = { storage: true, selling: true, money: true };

/** What to show to who is signed in. What is not open yet is there for those who use it or have early access. */
export async function getMyOpenings(db: StorageClient): Promise<Openings> {
  const { data, error } = await db.rpc('my_openings');
  if (error) return ALL_OPEN;
  return openingsSchema.nullable().catch(null).parse(data) ?? ALL_OPEN;
}

/** For the back office: whether this customer sees what is not open yet. */
export async function hasEarlyAccess(db: StorageClient, customerId: string): Promise<boolean> {
  const { data, error } = await db
    .from('profiles')
    .select('early_access')
    .eq('id', customerId)
    .maybeSingle();
  if (error) throw new ActionError(error.message, error.code);
  return data?.early_access ?? false;
}

export async function setEarlyAccess(db: StorageClient, customerId: string, on: boolean) {
  const { error } = await db.rpc('set_early_access', { p_customer_id: customerId, p_on: on });
  if (error) throw new ActionError(error.message, error.code);
}
