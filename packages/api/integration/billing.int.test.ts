import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  approvePayout,
  chargeDueStatements,
  createCustomer,
  getMyCard,
  getPayoutSummary,
  listMyStatements,
  previousMonth,
  requestPayout,
  runStatements,
  startCardSetup,
  startPayoutOnboarding,
} from '../src';
import { API_URL, serviceClient, signedIn } from './setup';
import { StripeStandIn } from './stripe-stand-in';

// Matches supabase/config.jsonc (local only).
const WEBHOOK_SECRET = 'whsec_local_stand_in';
const signer = new Stripe('sk_test_local_stand_in');
const stripe = new StripeStandIn();
const period = previousMonth(
  new Date().toLocaleDateString('en-CA', { timeZone: 'America/Vancouver' }),
);

async function sendWebhook(
  event: { id: string; type: string; data: { object: unknown } },
  secret = WEBHOOK_SECRET,
) {
  const payload = JSON.stringify({
    object: 'event',
    api_version: '2026-11-18.endive',
    created: 0,
    ...event,
  });
  const header = signer.webhooks.generateTestHeaderString({ payload, secret });
  const res = await fetch(`${API_URL}/functions/v1/stripe-webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': header },
    body: payload,
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

/** A new customer with a bin rented since the start of last month. */
async function customerWithBin(name: string) {
  const staff = await signedIn('staff@storage.test');
  const email = `billing-${name.toLowerCase()}-${Date.now()}@storage.test`;
  const { profile } = await createCustomer(staff, { email, full_name: `${name} Billing` });
  const svc = serviceClient();
  await svc.auth.admin.updateUserById(profile.id, { password: 'password123' });

  const { data: bin } = await svc
    .from('locations')
    .insert({
      parent_id: '10000000-0000-4000-a000-0000000000c3',
      kind: 'bin',
      name: `BILL-${Date.now().toString(36)}-${name}`,
    })
    .select('id')
    .single();
  const startedAt = new Date(`${period}T12:00:00-08:00`).toISOString();
  const { error } = await svc.from('rentals').insert({
    customer_id: profile.id,
    location_id: bin!.id,
    kind: 'bin',
    started_at: startedAt,
  });
  if (error) throw error;
  return { id: profile.id, db: await signedIn(email) };
}

beforeAll(() => stripe.start());
afterAll(() => stripe.stop());

describe('billing with Stripe (stand-in)', () => {
  it('saves a card, bills last month, charges it once, and ignores a repeated webhook', async () => {
    const ann = await customerWithBin('Ann');
    expect(await getMyCard(ann.db, ann.id)).toBeNull();

    stripe.nextCard = 'visa';
    const url = await startCardSetup(ann.db);
    const sessionCall = stripe.callsTo('POST', '/v1/checkout/sessions').at(-1)!;
    expect(sessionCall.body.mode).toBe('setup');
    expect(sessionCall.body.currency).toBe('cad');
    // From the app: a page that says to go back to it. From the website: the page they were on.
    expect(sessionCall.body.success_url).toMatch(/\/app-return\?for=card&outcome=saved$/);
    await startCardSetup(ann.db, 'pickups');
    expect(stripe.callsTo('POST', '/v1/checkout/sessions').at(-1)!.body).toMatchObject({
      success_url: expect.stringMatching(/\/pickups\?card=saved$/),
      cancel_url: expect.stringMatching(/\/pickups\?card=cancelled$/),
    });
    // Only a card, and no Link: Stripe can offer Link even when only cards are allowed.
    expect(sessionCall.body['allowed_payment_method_types[0]']).toBe('card');
    expect(sessionCall.body['allowed_payment_method_types[1]']).toBeUndefined();
    expect(sessionCall.body['wallet_options[link][display]']).toBe('never');
    // Removed from Stripe's API in 2026-09-30.
    expect(Object.keys(sessionCall.body).some((k) => k.startsWith('payment_method_types'))).toBe(
      false,
    );
    const { data: linked } = await serviceClient()
      .from('profiles')
      .select('stripe_customer_id')
      .eq('id', ann.id)
      .single();
    expect(linked?.stripe_customer_id).toMatch(/^cus_/);

    // Stripe confirms the session; we look up the card and save it.
    const sessionId = url.split('/').at(-1)!;
    const completed = {
      id: `evt_${randomUUID()}`,
      type: 'checkout.session.completed',
      data: {
        object: {
          id: sessionId,
          object: 'checkout.session',
          mode: 'setup',
          customer: linked!.stripe_customer_id,
          setup_intent: stripe.lastSetupIntent,
        },
      },
    };
    expect((await sendWebhook(completed)).status).toBe(200);
    expect(await getMyCard(ann.db, ann.id)).toEqual({ brand: 'visa', last4: '4242' });
    expect((await sendWebhook(completed)).body.duplicate).toBe(true);
    expect((await sendWebhook(completed, 'whsec_wrong')).status).toBe(400);

    // A setup that saved something other than a card leaves the card on file alone.
    stripe.nextCard = 'link';
    await startCardSetup(ann.db);
    const notACard = structuredClone(completed);
    notACard.id = `evt_${randomUUID()}`;
    notACard.data.object.setup_intent = stripe.lastSetupIntent;
    expect((await sendWebhook(notACard)).status).toBe(200);
    expect(await getMyCard(ann.db, ann.id)).toEqual({ brand: 'visa', last4: '4242' });
    stripe.nextCard = 'visa';

    // Last month's statement: a whole month of one bin.
    const admin = await signedIn('admin@storage.test');
    await runStatements(admin, period);
    const [statement] = await listMyStatements(ann.db, ann.id);
    expect(statement).toMatchObject({
      period,
      storage: 1500,
      total_charges: 1500,
      amount_due: 1500,
      status: 'due',
    });

    // The charge job: one PaymentIntent, off session, with the saved card.
    const result = await chargeDueStatements(admin);
    expect(result.paid).toBeGreaterThanOrEqual(1);
    const charge = stripe
      .callsTo('POST', '/v1/payment_intents')
      .find((c) => c.body['metadata[statement_id]'] === statement!.id)!;
    expect(charge.body).toMatchObject({
      amount: '1500',
      currency: 'cad',
      off_session: 'true',
      confirm: 'true',
      payment_method: 'pm_card_visa',
    });
    expect(charge.idempotencyKey).toBe(`statement:${statement!.id}:1`);
    const [paid] = await listMyStatements(ann.db, ann.id);
    expect(paid?.status).toBe('paid');

    // Stripe's webhook for the same payment arrives twice: nothing changes.
    const succeeded = (eventId: string) => ({
      id: eventId,
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: stripe.paymentIntentFor.get(statement!.id),
          object: 'payment_intent',
          amount: 1500,
          amount_received: 1500,
          customer: linked!.stripe_customer_id,
          metadata: { statement_id: statement!.id },
        },
      },
    });
    const eventId = `evt_${randomUUID()}`;
    expect((await sendWebhook(succeeded(eventId))).status).toBe(200);
    expect((await sendWebhook(succeeded(eventId))).body.duplicate).toBe(true);
    // Even as a different event (Stripe can send one twice under two ids).
    expect((await sendWebhook(succeeded(`evt_${randomUUID()}`))).status).toBe(200);
    const { data: payments } = await serviceClient()
      .from('ledger_entries')
      .select('amount')
      .eq('customer_id', ann.id)
      .eq('type', 'payment');
    expect(payments).toEqual([{ amount: -1500 }]);

    // A webhook naming Ann's statement but another Stripe customer is ignored.
    await sendWebhook({
      id: `evt_${randomUUID()}`,
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_forged',
          object: 'payment_intent',
          amount: 999,
          amount_received: 999,
          customer: 'cus_someone_else',
          metadata: { statement_id: statement!.id },
        },
      },
    });
    // Stripe refunds the payment (sent twice): the amount goes back on Ann's bill once.
    const refund = (eventId: string) => ({
      id: eventId,
      type: 'refund.created',
      data: {
        object: {
          id: 'refund_ann_1',
          object: 'refund',
          amount: 1500,
          payment_intent: stripe.paymentIntentFor.get(statement!.id),
        },
      },
    });
    expect((await sendWebhook(refund(`evt_${randomUUID()}`))).status).toBe(200);
    expect((await sendWebhook(refund(`evt_${randomUUID()}`))).status).toBe(200);
    const { data: entries } = await serviceClient()
      .from('ledger_entries')
      .select('type, amount')
      .eq('customer_id', ann.id)
      .in('type', ['payment', 'adjustment']);
    expect(entries?.map((e) => `${e.type} ${e.amount}`).sort()).toEqual([
      'adjustment 1500',
      'payment -1500',
    ]);

    // Charging again finds nothing new for Ann.
    await chargeDueStatements(admin);
    expect(
      stripe
        .callsTo('POST', '/v1/payment_intents')
        .filter((c) => c.body['metadata[statement_id]'] === statement!.id),
    ).toHaveLength(1);
  });

  it('a declined card fails the bill, tells the customer and sets a retry', async () => {
    const bo = await customerWithBin('Bo');
    stripe.nextCard = 'declined';
    const url = await startCardSetup(bo.db);
    const { data: linked } = await serviceClient()
      .from('profiles')
      .select('stripe_customer_id')
      .eq('id', bo.id)
      .single();
    await sendWebhook({
      id: `evt_${randomUUID()}`,
      type: 'checkout.session.completed',
      data: {
        object: {
          id: url.split('/').at(-1),
          object: 'checkout.session',
          mode: 'setup',
          customer: linked!.stripe_customer_id,
          setup_intent: stripe.lastSetupIntent,
        },
      },
    });
    const admin = await signedIn('admin@storage.test');
    await runStatements(admin, period);
    await chargeDueStatements(admin);

    const [statement] = await listMyStatements(bo.db, bo.id);
    expect(statement).toMatchObject({ status: 'failed', last_error: 'card_declined', attempts: 1 });
    expect(new Date(statement!.next_attempt_at!).getTime()).toBeGreaterThan(
      Date.now() + 2.9 * 86_400_000,
    );
    const { data: notes } = await serviceClient()
      .from('notifications')
      .select('kind')
      .eq('user_id', bo.id)
      .eq('kind', 'payment_failed');
    expect(notes).toHaveLength(1);

    // The webhook for the same decline changes nothing more.
    const { data: piRow } = await serviceClient()
      .from('statements')
      .select('stripe_payment_intent_id')
      .eq('id', statement!.id)
      .single();
    await sendWebhook({
      id: `evt_${randomUUID()}`,
      type: 'payment_intent.payment_failed',
      data: {
        object: {
          id: piRow!.stripe_payment_intent_id,
          object: 'payment_intent',
          customer: linked!.stripe_customer_id,
          metadata: { statement_id: statement!.id, attempt: '1' },
          last_payment_error: { code: 'card_declined' },
        },
      },
    });
    const { count } = await serviceClient()
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', bo.id)
      .eq('kind', 'payment_failed');
    expect(count).toBe(1);
  });

  it('pays out only credit past its return window, after the bank account is added', async () => {
    const cy = await customerWithBin('Cy');
    const svc = serviceClient();
    const past = new Date(Date.now() - 20 * 86_400_000).toISOString();
    const future = new Date(Date.now() + 10 * 86_400_000).toISOString();
    const sale = (
      key: string,
      type: 'sale_credit' | 'commission',
      amount: number,
      availableAt: string,
    ) => ({
      customer_id: cy.id,
      type,
      amount,
      description: type === 'sale_credit' ? 'Sold: test' : 'Commission: test',
      idempotency_key: `${key}:${type}:${cy.id}`,
      available_at: availableAt,
    });
    // An $80 sale three weeks ago (window over) and a $50 sale this week (window open).
    const { error } = await svc
      .from('ledger_entries')
      .insert([
        sale('old', 'sale_credit', -8000, past),
        sale('old', 'commission', 2400, past),
        sale('new', 'sale_credit', -5000, future),
        sale('new', 'commission', 1500, future),
      ]);
    if (error) throw error;

    const summary = await getPayoutSummary(cy.db);
    expect(summary).toMatchObject({
      credit: 9100,
      payable: 5600,
      pending_credit: 3500,
      bank_ready: false,
      minimum: 2500,
    });

    // No bank account yet.
    await expect(requestPayout(cy.db, randomUUID())).rejects.toMatchObject({ hint: 'no_bank' });

    // First time: Stripe-hosted onboarding for a v2 recipient account.
    const first = await startPayoutOnboarding(cy.db);
    expect(first.ready).toBe(false);
    expect(first.url).toMatch(/^https:\/\/connect\.stripe\.com\//);
    const created = stripe.callsTo('POST', '/v2/core/accounts').at(-1)!;
    expect(created.body).toMatchObject({
      dashboard: 'express',
      'configuration[recipient][capabilities][stripe_balance][stripe_transfers][requested]': 'true',
      'defaults[responsibilities][fees_collector]': 'application',
      'defaults[responsibilities][losses_collector]': 'application',
    });
    const { data: profile } = await svc
      .from('profiles')
      .select('stripe_connect_account_id')
      .eq('id', cy.id)
      .single();
    const account = profile!.stripe_connect_account_id!;

    // They finish Stripe's form; back in the app, payouts are ready.
    stripe.activeAccounts.add(account);
    expect(await startPayoutOnboarding(cy.db)).toEqual({ ready: true });
    expect(stripe.callsTo('POST', '/v2/core/accounts')).toHaveLength(1);

    const payoutId = randomUUID();
    expect((await requestPayout(cy.db, payoutId)).amount).toBe(5600);
    expect((await requestPayout(cy.db, payoutId)).amount).toBe(5600);

    // Only an admin approves.
    const staff = await signedIn('staff@storage.test');
    await expect(approvePayout(staff, payoutId)).rejects.toThrow(/Only admins/);
    const admin = await signedIn('admin@storage.test');
    expect(await approvePayout(admin, payoutId)).toMatchObject({ status: 'paid' });
    expect(await approvePayout(admin, payoutId)).toMatchObject({ status: 'paid' });

    const transfers = stripe
      .callsTo('POST', '/v1/transfers')
      .filter((c) => c.body['metadata[payout_id]'] === payoutId);
    expect(transfers).toHaveLength(1);
    expect(transfers[0]!.body).toMatchObject({
      amount: '5600',
      currency: 'cad',
      destination: account,
    });
    const { data: payouts } = await svc
      .from('ledger_entries')
      .select('amount')
      .eq('customer_id', cy.id)
      .eq('type', 'payout');
    expect(payouts).toEqual([{ amount: 5600 }]);
    expect(await getPayoutSummary(cy.db)).toMatchObject({ payable: 0, pending_credit: 3500 });
  });
});
