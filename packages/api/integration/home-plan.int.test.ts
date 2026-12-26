import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  addOwnPlace,
  cancelHomePlan,
  getCustomerHomePlan,
  getHomePlan,
  getMyCard,
  setHomeUnlimited,
  startCardSetup,
  startHomePlan,
} from '../src';
import { newCustomer } from './customers';
import { serviceClient, signedIn } from './setup';
import { StripeStandIn } from './stripe-stand-in';
import { sendWebhook } from './stripe-webhook';

const stripe = new StripeStandIn();
beforeAll(() => stripe.start());
afterAll(() => stripe.stop());

const send = async (type: string, object: unknown) =>
  expect((await sendWebhook({ id: `evt_${randomUUID()}`, type, data: { object } })).status).toBe(
    200,
  );
const idIn = (url: string) => url.split('/').at(-1)!;
const planCalls = (id: string) => stripe.callsTo('POST', `/v1/subscriptions/${id}`);

/** They pay on Stripe's page, and Stripe tells us. */
async function pay(url: string): Promise<string> {
  const session = stripe.payForPlan(idIn(url));
  await send('checkout.session.completed', session);
  return session.subscription!;
}

it('starts, is cancelled, kept, and ends', async () => {
  const ida = await newCustomer('Ida');
  const home = randomUUID();
  await addOwnPlace(ida.db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnPlace(ida.db, { id: randomUUID(), kind: 'locker', name: 'Garage', parentId: home });
  const attic = { id: randomUUID(), kind: 'locker', name: 'Attic', parentId: home } as const;
  await expect(addOwnPlace(ida.db, attic)).rejects.toMatchObject({ hint: 'free_limit' });
  expect(await getHomePlan(ida.db, ida.id)).toMatchObject({
    unlimited: false,
    rooms: 1,
    price_cents: 1500,
    status: null,
  });

  // Two tabs: only the last page can be paid.
  stripe.nextCard = 'visa';
  const first = await startHomePlan(ida.db);
  const url = await startHomePlan(ida.db);
  expect(() => stripe.payForPlan(idIn(first))).toThrow();
  const [, call] = stripe.callsTo('POST', '/v1/checkout/sessions');
  expect(call!.body).toMatchObject({
    mode: 'subscription',
    'line_items[0][quantity]': '1',
    'allowed_payment_method_types[0]': 'card',
    'wallet_options[link][display]': 'never',
    success_url: expect.stringMatching(/\/places\/plan\?plan=started$/),
    cancel_url: expect.stringMatching(/\/places\/plan\?plan=cancelled$/),
  });
  // One price for both.
  const prices = stripe.callsTo('POST', '/v1/prices');
  expect(prices.length).toBeLessThanOrEqual(1);
  expect((await getHomePlan(ida.db, ida.id)).unlimited).toBe(false);

  const plan = await pay(url);
  expect(await getHomePlan(ida.db, ida.id)).toMatchObject({
    unlimited: true,
    status: 'active',
    price_cents: 1500,
    cancels: false,
  });
  // The card is the one for the storage bills too.
  expect(await getMyCard(ida.db, ida.id)).toEqual({ brand: 'visa', last4: '4242' });
  await addOwnPlace(ida.db, attic);
  await expect(startHomePlan(ida.db)).rejects.toThrow('You have this plan already.');

  await cancelHomePlan(ida.db, true);
  expect(await getHomePlan(ida.db, ida.id)).toMatchObject({ unlimited: true, cancels: true });
  await cancelHomePlan(ida.db, false);
  expect(await getHomePlan(ida.db, ida.id)).toMatchObject({ unlimited: true, cancels: false });

  // An old message that arrives late does not bring it back: what Stripe says now counts.
  const late = structuredClone(stripe.changePlan(plan, {}));
  const ended = stripe.changePlan(plan, { status: 'canceled', ended_at: 1_800_000_000 });
  await send('customer.subscription.deleted', ended);
  await send('customer.subscription.updated', late);
  expect(await getHomePlan(ida.db, ida.id)).toMatchObject({
    unlimited: false,
    rooms: 2,
    status: null,
  });
  await expect(cancelHomePlan(ida.db, true)).rejects.toThrow('You have no plan to change.');
  const { count } = await serviceClient()
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', ida.id)
    .eq('kind', 'plan_ended');
  expect(count).toBe(1);
});

it('tries a failed payment again with a new card, and stops at once if they cancel then', async () => {
  const ola = await newCustomer('Ola');
  stripe.nextCard = 'visa';
  const plan = await pay(await startHomePlan(ola.db));
  await send('customer.subscription.updated', stripe.changePlan(plan, { status: 'past_due' }));
  expect(await getHomePlan(ola.db, ola.id)).toMatchObject({ unlimited: true, status: 'past_due' });

  const newCard = async (card: 'visa' | 'declined') => {
    stripe.nextCard = card;
    await startCardSetup(ola.db, 'places/plan');
    const { customer } = stripe.changePlan(plan, {});
    await send('checkout.session.completed', {
      object: 'checkout.session',
      mode: 'setup',
      customer,
      setup_intent: stripe.lastSetupIntent,
    });
  };
  await newCard('declined');
  expect(stripe.changePlan(plan, {}).status).toBe('past_due');
  await newCard('visa');
  expect(planCalls(plan).at(-1)!.body.default_payment_method).toBe('pm_card_visa');
  await send('customer.subscription.updated', stripe.changePlan(plan, {}));
  expect(await getHomePlan(ola.db, ola.id)).toMatchObject({ status: 'active' });

  await send('customer.subscription.updated', stripe.changePlan(plan, { status: 'past_due' }));
  await cancelHomePlan(ola.db, true);
  expect(stripe.callsTo('DELETE', `/v1/subscriptions/${plan}`)).toHaveLength(1);
  expect(await getHomePlan(ola.db, ola.id)).toMatchObject({ unlimited: false, status: null });
});

it('is only for customers, and an admin can give it for free', async () => {
  const uma = await newCustomer('Uma');
  const staff = await signedIn('staff@storage.test');
  const admin = await signedIn('admin@storage.test');
  await expect(startHomePlan(staff)).rejects.toThrow('Only customers have a plan');
  await expect(setHomeUnlimited(staff, uma.id, true)).rejects.toThrow();
  await setHomeUnlimited(admin, uma.id, true);
  expect(await getCustomerHomePlan(admin, uma.id)).toEqual({ free: true, paid: null });
  expect(await getHomePlan(uma.db, uma.id)).toMatchObject({ unlimited: true, status: null });
  await expect(startHomePlan(uma.db)).rejects.toThrow('You have unlimited rooms and things');
});

it('leaves other subscriptions of the same customer alone', async () => {
  const eva = await newCustomer('Eva');
  const plan = await pay(await startHomePlan(eva.db));
  const other = stripe.changePlan(plan, {
    metadata: { kind: 'something_else' },
    status: 'canceled',
  });
  await send('customer.subscription.deleted', other);
  expect((await getHomePlan(eva.db, eva.id)).unlimited).toBe(true);
});
