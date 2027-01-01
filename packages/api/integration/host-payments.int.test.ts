import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  chargeHosts,
  createCustomer,
  getHostStorage,
  getMyHostMoney,
  payBackHostCharge,
} from '../src';
import type { Database } from '../src/database.types';
import { serviceClient, signedIn } from './setup';
import { StripeStandIn } from './stripe-stand-in';
import { sendWebhook } from './stripe-webhook';

const stripe = new StripeStandIn();
beforeAll(() => stripe.start());
afterAll(() => stripe.stop());

const svc = serviceClient();

async function person(name: string, set: Database['public']['Tables']['profiles']['Update']) {
  const email = `host-pay-${name.toLowerCase()}-${Date.now()}@storage.test`;
  const { profile } = await createCustomer(await signedIn('staff@storage.test'), {
    email,
    full_name: `${name} Payments`,
  });
  await svc.auth.admin.updateUserById(profile.id, { password: 'password123' });
  const { error } = await svc.from('profiles').update(set).eq('id', profile.id);
  if (error) throw error;
  return { id: profile.id, db: await signedIn(email) };
}

/** One bin for a month, and taking it in. What a visit makes of it is tested in the database. */
async function charge(renter: string, host: string) {
  const { data, error } = await svc
    .from('host_charges')
    .insert({
      renter_id: renter,
      host_id: host,
      kind: 'visit',
      period_from: '2027-01-05',
      period_to: '2027-02-05',
      lines: [
        { what: 'bin_rent', count: 1, each_cents: 1500, cents: 1500 },
        { what: 'bin_intake', count: 1, each_cents: 1000, cents: 1000 },
      ],
      rent_cents: 1500,
      intake_cents: 1000,
      share_cents: 300,
      next_attempt_at: new Date().toISOString(),
    })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
}

const row = async (id: string) =>
  (await svc.from('host_charges').select('*').eq('id', id).single()).data!;
const madeFor = (id: string) =>
  stripe
    .callsTo('POST', '/v1/payment_intents')
    .filter((c) => c.body['metadata[host_charge_id]'] === id);
const event = (type: string, object: unknown) => ({
  id: `evt_${randomUUID()}`,
  type,
  data: { object },
});

it('splits a payment with the host, and never charges, pays or pays back twice', async () => {
  const admin = await signedIn('admin@storage.test');
  const customer = `cus_${randomUUID()}`;
  const account = `acct_${randomUUID()}`;
  const host = await person('Hana', { payouts_ready: true, stripe_connect_account_id: account });
  const renter = await person('Remy', {
    stripe_customer_id: customer,
    stripe_payment_method_id: 'pm_card_chargeDeclined',
  });
  await expect(chargeHosts(renter.db)).rejects.toThrow('Not allowed');

  // The card says no, and Stripe tells us once more.
  const id = await charge(renter.id, host.id);
  await chargeHosts(admin);
  expect(await row(id)).toMatchObject({ status: 'failed', failures: 1, attempts: 1 });
  const failed = event('payment_intent.payment_failed', {
    id: (await row(id)).payment_intent_id,
    object: 'payment_intent',
    customer,
    metadata: { host_charge_id: id, attempt: '1' },
    last_payment_error: { code: 'card_declined' },
  });
  expect((await sendWebhook(failed)).status).toBe(200);
  expect((await row(id)).failures).toBe(1);

  // Another card. Stripe makes the payment, but the answer is lost, and its key is forgotten.
  await svc.rpc('save_card', {
    p_stripe_customer_id: customer,
    p_payment_method_id: 'pm_card_visa',
    p_brand: 'visa',
    p_last4: '4242',
  });
  stripe.loseNextAnswer = true;
  await chargeHosts(admin);
  expect((await row(id)).status).toBe('processing');
  await svc
    .from('host_charges')
    .update({ claimed_at: new Date(Date.now() - 2 * 3_600_000).toISOString() })
    .eq('id', id);
  await chargeHosts(admin);
  const paid = await row(id);
  expect(paid).toMatchObject({ status: 'paid', attempts: 2 });
  expect(madeFor(id)).toHaveLength(2);
  expect(madeFor(id)[1]!.body).toMatchObject({
    amount: '2500',
    currency: 'cad',
    off_session: 'true',
    'transfer_data[destination]': account,
    'transfer_data[amount]': '2200',
  });

  // The same payment again, with someone else's name on it, and in another run.
  const pi = {
    id: paid.payment_intent_id,
    object: 'payment_intent',
    status: 'succeeded',
    customer,
  };
  const succeeded = event('payment_intent.succeeded', { ...pi, metadata: { host_charge_id: id } });
  expect((await sendWebhook(succeeded)).status).toBe(200);
  expect((await sendWebhook(succeeded)).body.duplicate).toBe(true);
  await chargeHosts(admin);
  expect(madeFor(id)).toHaveLength(2);
  const mails = await svc
    .from('notifications')
    .select('id')
    .eq('user_id', renter.id)
    .like('title', 'You paid%');
  expect(mails.data).toHaveLength(1);
  expect((await getMyHostMoney(host.db)).payments[0]).toMatchObject({
    renter: 'Remy',
    host_cents: 2200,
    status: 'paid',
  });

  // A part goes back, from the host too. The button twice, and the webhook.
  const back = { refundId: randomUUID(), chargeId: id, amountCents: 500, reason: 'A wet corner' };
  await expect(payBackHostCharge(renter.db, back)).rejects.toThrow('Only admins pay back');
  await payBackHostCharge(admin, back);
  await payBackHostCharge(admin, back);
  const refund = stripe.callsTo('POST', '/v1/refunds').at(-1)!;
  expect(refund.body).toMatchObject({ amount: '500', reverse_transfer: 'true' });
  const { data: kept } = await svc.from('host_refunds').select('*').eq('charge_id', id);
  expect(kept).toHaveLength(1);
  const refunded = event('refund.created', {
    id: kept![0]!.stripe_refund_id,
    object: 'refund',
    amount: 500,
    payment_intent: paid.payment_intent_id,
    transfer_reversal: 'trr_1',
    metadata: { host_refund_id: back.refundId },
  });
  expect((await sendWebhook(refunded)).status).toBe(200);
  expect(await row(id)).toMatchObject({ refunded_cents: 500, host_back_cents: 440 });
  expect((await getHostStorage(renter.db)).payments[0]).toMatchObject({ refunded_cents: 500 });
  await expect(
    payBackHostCharge(admin, { ...back, refundId: randomUUID(), amountCents: 2001 }),
  ).rejects.toThrow('At most $20.00 can go back');

  // Disputed and lost: the host's part is taken back once.
  const dispute = {
    id: `dp_${randomUUID()}`,
    object: 'dispute',
    amount: 2000,
    payment_intent: paid.payment_intent_id,
    status: 'lost',
  };
  for (const type of ['charge.dispute.closed', 'charge.dispute.updated'])
    expect((await sendWebhook(event(type, dispute))).status).toBe(200);
  expect(await row(id)).toMatchObject({ dispute: 'lost', host_back_cents: 2200 });
  const taken = stripe.calls.filter((c) => c.path.endsWith('/reversals'));
  expect(new Set(taken.map((c) => c.idempotencyKey)).size).toBe(1);
});

it('waits when the host cannot be paid, and does not blame the renter', async () => {
  const admin = await signedIn('admin@storage.test');
  const host = await person('Hugo', { payouts_ready: false });
  const renter = await person('Rosa', {
    stripe_customer_id: `cus_${randomUUID()}`,
    stripe_payment_method_id: 'pm_card_visa',
  });
  const id = await charge(renter.id, host.id);
  await chargeHosts(admin);
  expect(await row(id)).toMatchObject({ status: 'due', last_error: 'host_account' });
  expect(madeFor(id)).toHaveLength(0);
  const told = await svc.from('notifications').select('id').eq('user_id', renter.id);
  expect(told.data).toHaveLength(0);
});
