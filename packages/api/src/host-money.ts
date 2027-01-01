// Paying for storage with a host: what someone paid, what a host earned, and an admin's side of it.
import { HOST_BILL_PARTS, HOST_CHARGE_STATUSES } from '@storage/core';
import { z } from 'zod';
import { invoke } from './billing';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

function check(error: { message: string; code?: string; hint?: string | null } | null) {
  if (error) throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

const cents = z.number().int();

const billLine = z.object({
  what: z.enum(HOST_BILL_PARTS),
  count: z.number().int(),
  each_cents: cents,
  cents,
});

/** What their yes at the door costs. */
export const hostBill = z.object({
  from: z.string(),
  to: z.string(),
  lines: z.array(billLine),
  cents,
});
export type HostBill = z.infer<typeof hostBill>;

/** One payment: for what came with a visit, or for a month. */
const payment = z.object({
  id: z.uuid(),
  kind: z.enum(['visit', 'month']),
  from: z.string().nullable(),
  /** The first day that is not in it. */
  to: z.string().nullable(),
  lines: z.array(billLine),
  amount_cents: cents,
  refunded_cents: cents,
  status: z.enum(HOST_CHARGE_STATUSES),
  next_try_at: z.string().nullable(),
  dispute: z.enum(['open', 'won', 'lost']).nullable(),
  at: z.string(),
});
export const renterPayment = payment.extend({ host: z.string() });
export type HostPayment = z.infer<typeof renterPayment>;

const earning = payment
  .pick({ id: true, kind: true, from: true, to: true, lines: true, status: true, at: true })
  .extend({ renter: z.string(), share_cents: cents, host_cents: cents, host_back_cents: cents });
const hostMoney = z.object({
  share_bps: z.number().int(),
  bank_ready: z.boolean(),
  payments: z.array(earning),
});
export type HostMoney = z.infer<typeof hostMoney>;

/** What a host earned, and whether their bank account is with Stripe. */
export async function getMyHostMoney(db: StorageClient): Promise<HostMoney> {
  const { data, error } = await db.rpc('my_host_money');
  check(error);
  return hostMoney.parse(data);
}

export const adminHostPayment = payment.extend({
  application_id: z.uuid().nullable(),
  renter_id: z.uuid(),
  renter: z.string().nullable(),
  host: z.string().nullable(),
  host_cents: cents,
  share_cents: cents,
  host_back_cents: cents,
  last_error: z.string().nullable(),
  payment_intent_id: z.string().nullable(),
});
export type AdminHostPayment = z.infer<typeof adminHostPayment>;

/** Payments that failed, wait or are disputed, of every host. */
export async function listHostPaymentTrouble(db: StorageClient): Promise<AdminHostPayment[]> {
  const { data, error } = await db.rpc('host_payments_to_look_at');
  check(error);
  return z.array(adminHostPayment).parse(data);
}

/** Charges what is due now. It also runs by itself: at each handover, and every hour. */
export async function chargeHosts(
  db: StorageClient,
): Promise<{ paid: number; failed: number; pending: number; held: number }> {
  const n = z.number().int();
  return z
    .object({ paid: n, failed: n, pending: n, held: n })
    .parse(await invoke(db, 'charge-hosts', {}));
}

export async function tryHostChargeAgain(db: StorageClient, id: string): Promise<void> {
  check((await db.rpc('try_host_charge_again', { p_id: id })).error);
}

/** Nobody pays it any more. */
export async function letHostChargeGo(db: StorageClient, id: string): Promise<void> {
  check((await db.rpc('let_host_charge_go', { p_id: id })).error);
}

export const payBackSchema = z.object({
  refundId: z.uuid(),
  chargeId: z.uuid(),
  amountCents: z.number({ message: 'Give an amount.' }).int().positive('Give an amount.'),
  reason: z.string().trim().min(3, 'Say why. Both of them read it.').max(500),
});

/** Back to the renter's card. The host's part comes from the host. The id makes a second try harmless. */
export async function payBackHostCharge(
  db: StorageClient,
  input: z.input<typeof payBackSchema>,
): Promise<void> {
  const r = payBackSchema.parse(input);
  await invoke(db, 'refund-host', {
    refund_id: r.refundId,
    charge_id: r.chargeId,
    amount_cents: r.amountCents,
    reason: r.reason,
  });
}
