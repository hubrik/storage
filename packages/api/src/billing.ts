import { z } from 'zod';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

function fail(error: { message: string; code?: string; hint?: string | null }): never {
  throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

type Answer = { status: number; json: () => Promise<unknown> };
const isAnswer = (x: unknown): x is Answer =>
  typeof x === 'object' && x !== null && 'json' in x && typeof x.json === 'function';

/**
 * Call an edge function and turn its { error } body into a readable Error. Never passes on the
 * client's own technical message.
 */
export async function invoke(db: StorageClient, name: string, body: unknown): Promise<unknown> {
  const { data, error } = await db.functions.invoke(name, {
    body: body as Record<string, unknown>,
  });
  if (error) {
    const context: unknown = (error as { context?: unknown }).context;
    // Not `instanceof Response`: on a phone, Expo's fetch answers with a class of its own.
    if (!isAnswer(context))
      throw new ActionError('We could not reach the server. Check your connection and try again.');
    const parsed = z
      .object({ error: z.string().min(1) })
      .safeParse(await context.json().catch(() => null));
    throw new ActionError(
      parsed.success
        ? parsed.data.error
        : 'Something went wrong on our side. Try again in a minute.',
      String(context.status),
    );
  }
  return data;
}

export const statementStatusSchema = z.enum([
  'settled',
  'due',
  'processing',
  'paid',
  'failed',
  'carried_over',
]);
export type StatementStatus = z.infer<typeof statementStatusSchema>;

export const statementSchema = z.object({
  id: z.uuid(),
  customer_id: z.uuid(),
  period: z.string(),
  storage: z.number().int(),
  intake: z.number().int(),
  tax: z.number().int(),
  adjustments: z.number().int(),
  sales: z.number().int(),
  commission: z.number().int(),
  total_charges: z.number().int(),
  credit_applied: z.number().int(),
  carried_in: z.number().int(),
  amount_due: z.number().int(),
  status: statementStatusSchema,
  attempts: z.number().int(),
  next_attempt_at: z.string().nullable(),
  last_error: z.string().nullable(),
  paid_at: z.string().nullable(),
  created_at: z.string(),
});
export type Statement = z.infer<typeof statementSchema>;

const STATEMENT_COLUMNS =
  'id, customer_id, period, storage, intake, tax, adjustments, sales, commission, total_charges, credit_applied, carried_in, amount_due, status, attempts, next_attempt_at, last_error, paid_at, created_at';

// ---------------------------------------------------------------------------
// Customer
// ---------------------------------------------------------------------------

export async function listMyStatements(
  db: StorageClient,
  userId: string,
  limit = 12,
): Promise<Statement[]> {
  const { data, error } = await db
    .from('statements')
    .select(STATEMENT_COLUMNS)
    .eq('customer_id', userId)
    .order('period', { ascending: false })
    .limit(limit);
  if (error) fail(error);
  return z.array(statementSchema).parse(data);
}

export const cardSchema = z.object({ brand: z.string(), last4: z.string() }).nullable();
export type Card = z.infer<typeof cardSchema>;

export async function getMyCard(db: StorageClient, userId: string): Promise<Card> {
  const { data, error } = await db
    .from('profiles')
    .select('card_brand, card_last4')
    .eq('id', userId)
    .single();
  if (error) fail(error);
  return data.card_brand && data.card_last4
    ? { brand: data.card_brand, last4: data.card_last4 }
    : null;
}

/** Must this customer save a card before booking a pickup? */
export async function needsCard(db: StorageClient, userId: string): Promise<boolean> {
  const [card, settings] = await Promise.all([
    getMyCard(db, userId),
    db.from('settings').select('card_required').single(),
  ]);
  if (settings.error) fail(settings.error);
  return settings.data.card_required && !card;
}

/** The page of the website that Stripe sends someone back to. Left out: they are in the app. */
export type StripeReturn =
  'money' | 'pickups' | 'drop-off' | 'deliveries' | 'places/plan' | 'places/host' | 'transfer/host';

/** Opens Stripe's card page: returns its URL. The card is saved when Stripe confirms. */
export async function startCardSetup(db: StorageClient, from?: StripeReturn): Promise<string> {
  return z.object({ url: z.url() }).parse(await invoke(db, 'billing-card', { from })).url;
}

export const payoutSummarySchema = z.object({
  credit: z.number().int(),
  owed: z.number().int(),
  payable: z.number().int(),
  pending_credit: z.number().int(),
  next_available_at: z.string().nullable(),
  minimum: z.number().int(),
  bank_ready: z.boolean(),
  open_request: z
    .object({ id: z.uuid(), amount: z.number().int(), status: z.string(), created_at: z.string() })
    .nullable(),
});
export type PayoutSummary = z.infer<typeof payoutSummarySchema>;

export async function getPayoutSummary(db: StorageClient): Promise<PayoutSummary> {
  const { data, error } = await db.rpc('payout_summary');
  if (error) fail(error);
  return payoutSummarySchema.parse(data);
}

/** First payout: Stripe's bank account page. Returns ready, or the page to open. */
export async function startPayoutOnboarding(
  db: StorageClient,
  from?: StripeReturn,
): Promise<{ ready: boolean; url?: string }> {
  return z
    .object({ ready: z.boolean(), url: z.url().optional() })
    .parse(await invoke(db, 'payout-onboarding', { from }));
}

/** Ask for everything that can be paid out. The id makes a repeated tap harmless. */
export async function requestPayout(
  db: StorageClient,
  payoutId: string,
): Promise<{ amount: number }> {
  const { data, error } = await db.rpc('request_payout', { p_payout_id: payoutId });
  if (error) fail(error);
  return z.object({ amount: z.number().int() }).parse(data);
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export const adminStatementSchema = statementSchema.extend({
  customer: z.object({ full_name: z.string().nullable(), email: z.string().nullable() }).nullable(),
});
export type AdminStatement = z.infer<typeof adminStatementSchema>;

export async function listStatements(db: StorageClient, period: string): Promise<AdminStatement[]> {
  const { data, error } = await db
    .from('statements')
    .select(`${STATEMENT_COLUMNS}, customer:profiles!statements_customer_id_fkey(full_name, email)`)
    .eq('period', period)
    .order('created_at');
  if (error) fail(error);
  return z.array(adminStatementSchema).parse(data);
}

export async function listFailedStatements(db: StorageClient): Promise<AdminStatement[]> {
  const { data, error } = await db
    .from('statements')
    .select(`${STATEMENT_COLUMNS}, customer:profiles!statements_customer_id_fkey(full_name, email)`)
    .eq('status', 'failed')
    .order('period');
  if (error) fail(error);
  return z.array(adminStatementSchema).parse(data);
}

export async function runStatements(db: StorageClient, period: string): Promise<number> {
  const { data, error } = await db.rpc('run_statements', { p_period: period });
  if (error) fail(error);
  return z.number().int().parse(data);
}

/** Charge every bill that is due now (the daily job does the same). */
export async function chargeDueStatements(
  db: StorageClient,
): Promise<{ claimed: number; paid: number; failed: number; pending: number }> {
  return z
    .object({ claimed: z.number(), paid: z.number(), failed: z.number(), pending: z.number() })
    .parse(await invoke(db, 'charge-statements', {}));
}

export const adjustmentSchema = z.object({
  adjustmentId: z.uuid(),
  customerId: z.uuid(),
  amount: z
    .number()
    .int()
    .refine((n) => n !== 0, 'Give an amount'),
  reason: z.string().trim().min(3, 'Give a reason').max(200),
});
export type AdjustmentInput = z.infer<typeof adjustmentSchema>;

export async function postAdjustment(db: StorageClient, input: AdjustmentInput): Promise<string> {
  const a = adjustmentSchema.parse(input);
  const { data, error } = await db.rpc('post_adjustment', {
    p_adjustment_id: a.adjustmentId,
    p_customer_id: a.customerId,
    p_amount: a.amount,
    p_reason: a.reason,
  });
  if (error) fail(error);
  return z.uuid().parse(data);
}

export const adjustmentRowSchema = z.object({
  id: z.uuid(),
  amount: z.number().int(),
  description: z.string(),
  created_at: z.string(),
  customer: z.object({ full_name: z.string().nullable(), email: z.string().nullable() }).nullable(),
});
export async function listRecentAdjustments(db: StorageClient, limit = 20) {
  const { data, error } = await db
    .from('ledger_entries')
    .select(
      'id, amount, description, created_at, customer:profiles!ledger_entries_customer_id_fkey(full_name, email)',
    )
    .eq('type', 'adjustment')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) fail(error);
  return z.array(adjustmentRowSchema).parse(data);
}

export const payoutRowSchema = z.object({
  id: z.uuid(),
  customer_id: z.uuid(),
  amount: z.number().int(),
  status: z.enum(['requested', 'approved', 'paid', 'rejected', 'failed']),
  stripe_transfer_id: z.string().nullable(),
  note: z.string().nullable(),
  created_at: z.string(),
  decided_at: z.string().nullable(),
  customer: z.object({ full_name: z.string().nullable(), email: z.string().nullable() }).nullable(),
});
export type PayoutRow = z.infer<typeof payoutRowSchema>;

export async function listPayouts(db: StorageClient, limit = 50): Promise<PayoutRow[]> {
  const { data, error } = await db
    .from('payouts')
    .select(
      'id, customer_id, amount, status, stripe_transfer_id, note, created_at, decided_at, customer:profiles!payouts_customer_id_fkey(full_name, email)',
    )
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) fail(error);
  return z.array(payoutRowSchema).parse(data);
}

export async function approvePayout(
  db: StorageClient,
  payoutId: string,
): Promise<{ status: string }> {
  return z
    .object({ status: z.string() })
    .parse(await invoke(db, 'approve-payout', { payout_id: payoutId }));
}

export async function rejectPayout(
  db: StorageClient,
  payoutId: string,
  note: string,
): Promise<void> {
  const { error } = await db.rpc('reject_payout', { p_payout_id: payoutId, p_note: note });
  if (error) fail(error);
}

/** The first day of the month before the given date, as YYYY-MM-DD. */
export function previousMonth(today: string): string {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const prev = m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 };
  return `${prev.y}-${String(prev.m).padStart(2, '0')}-01`;
}

// ---------------------------------------------------------------------------
// Settings (admins): prices and rules
// ---------------------------------------------------------------------------

export const settingsSchema = z.object({
  bin_price_cents: z.number().int().min(0),
  oversized_price_cents: z.number().int().min(0),
  shelf_price_cents: z.number().int().min(0),
  intake_fee_cents: z.number().int().min(0),
  bin_intake_fee_cents: z.number().int().min(0),
  commission_rate_bps: z.number().int().min(0).max(10000),
  payout_minimum_cents: z.number().int().min(0),
  return_window_days: z.number().int().min(0).max(365),
  prorate_rentals: z.boolean(),
  storage_tax_rate_bps: z.number().int().min(0).max(10000),
  sales_tax_rate_bps: z.number().int().min(0).max(10000),
  payment_retry_days: z.array(z.number().int().min(1).max(60)).max(10),
  ebay_enabled: z.boolean(),
  facebook_enabled: z.boolean(),
  minimum_price_cents: z.number().int().min(100),
  card_required: z.boolean(),
  privacy_email: z.email().nullable(),
  photo_suggestions: z.boolean(),
  ai_suggestions_per_day: z.number().int().min(1).max(10000),
  pickup_photo_lists: z.boolean(),
  second_step_required: z.boolean(),
  home_plan_price_cents: z.number().int().min(100),
  free_rooms: z.number().int().min(0),
  free_things: z.number().int().min(0),
  storage_open: z.boolean(),
  selling_open: z.boolean(),
  hosts_open: z.boolean(),
  host_max_bins: z.number().int().min(1).max(1000),
  home_sales_open: z.boolean(),
  home_sale_fee_bps: z.number().int().min(0).max(10000),
  home_minimum_price_cents: z.number().int().min(100),
  home_ship_days: z.number().int().min(1).max(30),
  home_arrive_days: z.number().int().min(1).max(60),
  host_booking_open: z.boolean(),
  host_notice_renter_days: z.number().int().min(0).max(365),
  host_notice_host_days: z.number().int().min(0).max(365),
  host_share_bps: z.number().int().min(0).max(5000),
  host_check_days: z.number().int().min(1).max(365),
  host_check_hours: z.number().int().min(1).max(168),
  host_check_bins: z.number().int().min(1).max(20),
  host_claim_days: z.number().int().min(1).max(365),
});
export type Settings = z.infer<typeof settingsSchema>;

export async function getSettings(db: StorageClient): Promise<Settings> {
  const { data, error } = await db
    .from('settings')
    .select(
      'bin_price_cents, oversized_price_cents, shelf_price_cents, intake_fee_cents, bin_intake_fee_cents, commission_rate_bps, payout_minimum_cents, return_window_days, prorate_rentals, storage_tax_rate_bps, sales_tax_rate_bps, payment_retry_days, ebay_enabled, facebook_enabled, minimum_price_cents, card_required, privacy_email, photo_suggestions, ai_suggestions_per_day, pickup_photo_lists, second_step_required, home_plan_price_cents, free_rooms, free_things, storage_open, selling_open, hosts_open, host_max_bins, home_sales_open, home_sale_fee_bps, home_minimum_price_cents, home_ship_days, home_arrive_days, host_booking_open, host_notice_renter_days, host_notice_host_days, host_share_bps, host_check_days, host_check_hours, host_check_bins, host_claim_days',
    )
    .single();
  if (error) fail(error);
  return settingsSchema.parse(data);
}

export async function updateSettings(db: StorageClient, input: Settings): Promise<void> {
  const s = settingsSchema.parse(input);
  const { data, error } = await db.from('settings').update(s).eq('id', true).select('id');
  if (error) fail(error);
  if (!data?.length) throw new ActionError('Only admins change settings', '42501');
}
