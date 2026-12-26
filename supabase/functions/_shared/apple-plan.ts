// The monthly plan for unlimited rooms and things at home, bought in the iPhone app.
import { appleSubscription, type AppleTransaction } from './apple.ts';
import type { adminClient } from './auth.ts';

type Db = ReturnType<typeof adminClient>;

const time = (ms: number) => new Date(ms).toISOString();
const cents = (thousandths: number) => Math.round(thousandths / 10);

/** What Apple gave back of a payment, in cents. */
function refunded(t: AppleTransaction): number {
  if (!t.revocationDate) return 0;
  const share = Math.min((t.revocationPercentage ?? 100_000) / 100_000, 1);
  return Math.round(cents(t.price ?? 0) * share);
}

export type ApplePlan = {
  /** Who has it. Null: we know no account for it, and nothing was kept. */
  customerId: string | null;
  live: boolean;
};

/**
 * Asks Apple how a subscription stands now and keeps that, with what was paid. `caller` is who
 * asks, and gets it when nobody else has it. Null: Apple does not know it, or it is not our plan.
 */
export async function refreshApplePlan(
  db: Db,
  transactionId: string,
  caller: string | null = null,
): Promise<ApplePlan | null> {
  const s = await appleSubscription(transactionId);
  if (!s) return null;
  const { last } = s;
  const live = s.status === 'active' || s.status === 'past_due';
  const { data, error } = await db.rpc('record_apple_plan', {
    p_original_id: last.originalTransactionId,
    p_account_token: last.appAccountToken ?? null,
    p_caller: caller,
    p_status: s.status,
    p_price: cents(s.price),
    p_currency: last.currency ?? 'CAD',
    p_sandbox: s.sandbox,
    p_period_end: time(last.expiresDate),
    p_cancels: s.cancels,
    p_ended_at: live ? null : time(last.revocationDate ?? last.expiresDate),
  });
  if (error) throw new Error(`record_apple_plan: ${error.message}`);
  const customerId = data as string | null;
  if (!customerId) return { customerId, live };

  for (const t of s.payments) {
    const amount = cents(t.price ?? 0);
    if (amount <= 0) continue;
    const { error } = await db.rpc('record_apple_plan_payment', {
      p_original_id: last.originalTransactionId,
      p_transaction_id: t.transactionId,
      p_account_token: t.appAccountToken ?? null,
      p_amount: amount,
      p_currency: t.currency ?? 'CAD',
      p_refunded: refunded(t),
      p_paid_at: time(t.purchaseDate),
    });
    if (error) throw new Error(`record_apple_plan_payment: ${error.message}`);
  }
  return { customerId, live };
}
