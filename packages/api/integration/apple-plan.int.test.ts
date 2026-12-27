// The Unlimited plan bought in the iPhone app.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { claimApplePlan, getHomePlan, listPlanPayments, startHomePlan } from '../src';
import { AppleStandIn } from './apple-stand-in';
import { newCustomer } from './customers';
import { API_URL, SECRET_KEY } from './setup';
import { StripeStandIn } from './stripe-stand-in';

const apple = new AppleStandIn();
const stripe = new StripeStandIn();
beforeAll(() => Promise.all([apple.start(), stripe.start()]));
afterAll(() => Promise.all([apple.stop(), stripe.stop()]));

const send = (body: unknown) =>
  fetch(`${API_URL}/functions/v1/apple-webhook`, { method: 'POST', body: JSON.stringify(body) });
const tell = async (id: string, type: string) =>
  expect((await send(apple.message(id, type))).status).toBe(200);

it('is bought, renews, is cancelled and is paid back', async () => {
  const ana = await newCustomer('Ana');
  const id = apple.buy(ana.id);
  expect(await claimApplePlan(ana.db, id)).toBe(true);
  expect(await getHomePlan(ana.db, ana.id)).toMatchObject({
    unlimited: true,
    status: 'active',
    source: 'apple',
    price_cents: 1499,
    currency: 'CAD',
    cancels: false,
  });
  // The website does not sell it a second time.
  await expect(startHomePlan(ana.db)).rejects.toThrow('paid through Apple');

  apple.renew(id);
  await tell(id, 'DID_RENEW');
  await tell(id, 'DID_RENEW');
  expect(await listPlanPayments(ana.db, ana.id)).toHaveLength(2);

  apple.change(id, { renews: false });
  await tell(id, 'DID_CHANGE_RENEWAL_STATUS');
  expect(await getHomePlan(ana.db, ana.id)).toMatchObject({ unlimited: true, cancels: true });

  apple.refund(id, 50);
  await tell(id, 'REFUND');
  expect(await getHomePlan(ana.db, ana.id)).toMatchObject({ unlimited: false, source: null });
  const [last, first] = await listPlanPayments(ana.db, ana.id);
  expect(last).toMatchObject({ amount_cents: 1499, refunded_cents: 750 });
  expect(first).toMatchObject({ refunded_cents: 0 });
});

it('is kept when the app never came to say it, and only for who bought it', async () => {
  const [bo, cat] = [await newCustomer('Bo'), await newCustomer('Cat')];
  // Before the app is in the App Store, Apple turns the first question down.
  apple.inAppStore = false;
  const id = apple.buy(bo.id);
  await tell(id, 'SUBSCRIBED');
  apple.inAppStore = true;
  expect(await getHomePlan(bo.db, bo.id)).toMatchObject({ unlimited: true });
  await expect(claimApplePlan(cat.db, id)).rejects.toThrow('another STOR.IST account');
  expect(await getHomePlan(cat.db, cat.id)).toMatchObject({ unlimited: false });

  // Bought in the App Store itself, with no account of ours on it: for who restores it.
  const outside = apple.buy(undefined, 'production');
  await tell(outside, 'SUBSCRIBED');
  expect(await claimApplePlan(cat.db, outside)).toBe(true);
});

it('stops when Apple says so, also without a message', async () => {
  const dee = await newCustomer('Dee');
  const id = apple.buy(dee.id, 'production');
  await claimApplePlan(dee.db, id);
  const check = async () => {
    const res = await fetch(`${API_URL}/functions/v1/check-plans`, {
      method: 'POST',
      headers: { authorization: `Bearer ${SECRET_KEY}` },
    });
    expect(res.status).toBe(200);
    return getHomePlan(dee.db, dee.id);
  };
  apple.change(id, { status: 4 });
  expect(await check()).toMatchObject({ unlimited: true, status: 'past_due' });
  apple.change(id, { status: 3 });
  expect(await check()).toMatchObject({ unlimited: false, status: null });
  // The payment goes through after all.
  apple.change(id, { status: 1 });
  expect(await check()).toMatchObject({ unlimited: true, status: 'active' });
  apple.change(id, { status: 2 });
  expect(await check()).toMatchObject({ unlimited: false });
});

it('believes only Apple', async () => {
  const eli = await newCustomer('Eli');
  await expect(claimApplePlan(eli.db, '2000000000000001')).rejects.toThrow('does not know');
  await expect(claimApplePlan(eli.db, '../../x')).rejects.toThrow('which purchase');
  const other = apple.buy(eli.id, 'sandbox', 'ist.stor.customer.something.else');
  await expect(claimApplePlan(eli.db, other)).rejects.toThrow('does not know');
  expect(await getHomePlan(eli.db, eli.id)).toMatchObject({ unlimited: false });

  expect((await send({ signedPayload: 'nonsense' })).status).toBe(400);
  expect((await send({})).status).toBe(400);
  const test = Buffer.from('{"notificationType":"TEST","data":{}}').toString('base64url');
  expect((await send({ signedPayload: `a.${test}.b` })).status).toBe(200);
  const res = await fetch(`${API_URL}/functions/v1/apple-plan`, {
    method: 'POST',
    body: JSON.stringify({ transaction_id: other }),
  });
  expect(res.status).toBe(401);
});
