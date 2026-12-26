// What someone can list at home for free, and the monthly plan without a limit.
import type { HomePlan } from '@storage/core';
import { z } from 'zod';
import { invoke } from './billing';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

function check(error: { message: string; code?: string; hint?: string | null } | null) {
  if (error) throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

const liveStatus = z.enum(['trialing', 'active', 'past_due']);

const homePlanSchema = z.object({
  unlimited: z.boolean(),
  rooms: z.number().int(),
  things: z.number().int(),
  free_rooms: z.number().int(),
  free_things: z.number().int(),
  price_cents: z.number().int(),
  status: liveStatus.nullable(),
  paid_until: z.string().nullable(),
  cancels: z.boolean(),
  source: z.enum(['web', 'apple']).nullable(),
  currency: z.string(),
});

/** Of the customer, or of someone whose team they are on. Paying shows only to the customer. */
export async function getHomePlan(db: StorageClient, ownerId: string): Promise<HomePlan> {
  const { data, error } = await db.rpc('home_plan', { p_owner_id: ownerId }).single();
  check(error);
  return homePlanSchema.parse(data);
}

/** Opens Stripe's page to pay for the plan: returns its URL. The plan starts when Stripe confirms. */
export async function startHomePlan(db: StorageClient): Promise<string> {
  return z.object({ url: z.url() }).parse(await invoke(db, 'home-plan', { action: 'start' })).url;
}

/** Stop it at the end of the month that is paid, or go on after all. */
export async function cancelHomePlan(db: StorageClient, cancel: boolean): Promise<void> {
  await invoke(db, 'home-plan', { action: cancel ? 'cancel' : 'keep' });
}

/**
 * The iPhone app bought the plan, or found it again: Apple is asked how it stands, and it goes to
 * who is signed in. False when it has ended.
 */
export async function claimApplePlan(db: StorageClient, transactionId: string): Promise<boolean> {
  const answer = await invoke(db, 'apple-plan', { transaction_id: transactionId });
  return z.object({ live: z.boolean() }).parse(answer).live;
}

const planPaymentSchema = z.object({
  id: z.uuid(),
  amount_cents: z.number().int(),
  currency: z.string(),
  refunded_cents: z.number().int(),
  dispute: z.enum(['open', 'won', 'lost']).nullable(),
  paid_at: z.string(),
});
export type PlanPayment = z.infer<typeof planPaymentSchema>;

/** What a customer paid for the plan, the last first. For the customer and for admins. */
export async function listPlanPayments(
  db: StorageClient,
  customerId: string,
  limit = 12,
): Promise<PlanPayment[]> {
  const { data, error } = await db
    .from('home_plan_payments')
    .select('id, amount_cents, currency, refunded_cents, dispute, paid_at')
    .eq('customer_id', customerId)
    .order('paid_at', { ascending: false })
    .limit(limit);
  check(error);
  return z.array(planPaymentSchema).parse(data);
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

const customerPlanSchema = z.object({
  home_unlimited: z.boolean(),
  home_plans: z.array(
    z.object({
      status: z.string(),
      price_cents: z.number().int(),
      period_end: z.string(),
      cancels: z.boolean(),
      source: z.enum(['web', 'apple']),
      currency: z.string(),
      sandbox: z.boolean(),
    }),
  ),
});

/** Whether an admin gave it to them, and the last plan they paid for. */
export async function getCustomerHomePlan(db: StorageClient, customerId: string) {
  const { data, error } = await db
    .from('profiles')
    .select(
      'home_unlimited, home_plans(status, price_cents, period_end, cancels, source, currency, sandbox)',
    )
    .eq('id', customerId)
    .order('period_end', { referencedTable: 'home_plans', ascending: false })
    .limit(1, { referencedTable: 'home_plans' })
    .single();
  check(error);
  const { home_unlimited, home_plans } = customerPlanSchema.parse(data);
  return { free: home_unlimited, paid: home_plans[0] ?? null };
}

/** For admins: unlimited rooms and things at home without paying. */
export async function setHomeUnlimited(db: StorageClient, customerId: string, on: boolean) {
  const { error } = await db.rpc('set_home_unlimited', { p_customer_id: customerId, p_on: on });
  check(error);
}
