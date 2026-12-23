import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCustomer, sellItem, sendQueueOp, updateMyItem } from '../src';
import { EbayStandIn } from './ebay-stand-in';
import { putInShop } from './customers';
import { anonClient, API_URL, SECRET_KEY, serviceClient, signedIn } from './setup';
import { StripeStandIn } from './stripe-stand-in';

const ebay = new EbayStandIn();
const stripe = new StripeStandIn();
const signer = new Stripe('sk_test_local_stand_in');
const svc = serviceClient();
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function sync() {
  const res = await fetch(`${API_URL}/functions/v1/sync-listings`, {
    method: 'POST',
    headers: { authorization: `Bearer ${SECRET_KEY}`, 'content-type': 'application/json' },
    body: '{}',
  });
  expect(res.status).toBe(200);
  return (await res.json()) as {
    synced: number;
    failed: number;
    orders: number;
    conflicts: number;
  };
}

async function listing(itemId: string, channel: 'ebay' | 'facebook' = 'ebay') {
  const { data } = await svc
    .from('listings')
    .select('*')
    .eq('item_id', itemId)
    .eq('channel', channel)
    .single();
  return data!;
}

/** A household's thing for sale at $120 with a listing photo; returns ids and the seller's client. */
async function thingForSale(title: string) {
  const staff = await signedIn('staff@storage.test');
  const email = `xlist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@storage.test`;
  const { profile } = await createCustomer(staff, { email, full_name: 'Lee Lister' });
  await svc.auth.admin.updateUserById(profile.id, { password: 'password123' });
  const { data: locker } = await svc.from('locations').select('id').eq('name', 'Locker C').single();
  const { data: spot } = await svc
    .from('locations')
    .insert({
      parent_id: locker!.id,
      kind: 'spot',
      name: `X-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 4)}`,
    })
    .select()
    .single();
  const code = Array.from(
    { length: 8 },
    () => '23456789ABCDEFGHJKMNPQRSTUVWXYZ'[Math.floor(Math.random() * 31)],
  ).join('');
  await svc.from('labels').insert({
    code,
    target_type: 'spot',
    target_id: spot!.id,
    assigned_at: new Date().toISOString(),
  });
  const itemId = randomUUID();
  expect(
    await sendQueueOp(
      staff,
      { kind: 'intake', itemId, containerCode: code, ownerId: profile.id, size: 'oversized' },
      async () => new ArrayBuffer(4),
    ),
  ).toEqual({ ok: true });
  const path = `${itemId}/${randomUUID()}.png`;
  await svc.storage.from('item-photos').upload(path, png, { contentType: 'image/png' });
  await svc.from('item_photos').insert({ item_id: itemId, storage_path: path, kind: 'listing' });
  const seller = await signedIn(email);
  await updateMyItem(seller, itemId, { title, description: 'Well kept.' });
  await sellItem(seller, itemId, { listPrice: 12000, floorPrice: 10000 });
  // Nothing goes anywhere until staff have checked it.
  const { data: early } = await svc.from('listings').select('id').eq('item_id', itemId);
  expect(early).toEqual([]);
  await putInShop(itemId);
  return { itemId, seller };
}

async function buyOnStorefront(itemId: string) {
  await fetch(`${API_URL}/functions/v1/storefront-checkout`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ item_id: itemId }),
  });
  const session = stripe.paymentSessions.find((s) => s.metadata.item_id === itemId)!;
  const payload = JSON.stringify({
    id: `evt_${randomUUID()}`,
    object: 'event',
    api_version: '2026-11-18.endive',
    created: 0,
    type: 'checkout.session.completed',
    data: {
      object: {
        id: session.id,
        object: 'checkout.session',
        mode: 'payment',
        payment_status: 'paid',
        amount_total: session.amount,
        payment_intent: `pi_${session.id}`,
        metadata: session.metadata,
        customer_details: { name: 'Sam Shop', email: 'sam@buyer.test', phone: null },
      },
    },
  });
  const header = signer.webhooks.generateTestHeaderString({
    payload,
    secret: 'whsec_local_stand_in',
  });
  const res = await fetch(`${API_URL}/functions/v1/stripe-webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': header },
    body: payload,
  });
  expect(res.status).toBe(200);
}

function ebayOrder(
  itemId: string,
  orderId = `27-${Date.now()}-${Math.floor(Math.random() * 1e5)}`,
) {
  return {
    orderId,
    orderPaymentStatus: 'PAID',
    cancelStatus: { cancelState: 'NONE_REQUESTED' },
    totalMarketplaceFee: { value: '15.60', currency: 'CAD' },
    buyer: {
      username: 'bidder_one',
      buyerRegistrationAddress: { fullName: 'Robin Bidder', email: 'robin@members.ebay.test' },
    },
    lineItems: [{ sku: itemId, total: { value: '120.00', currency: 'CAD' } }],
  };
}

describe('cross-listing', () => {
  beforeAll(async () => {
    await Promise.all([ebay.start(), stripe.start()]);
    await svc.from('settings').update({ ebay_enabled: true }).eq('id', true);
  });
  afterAll(async () => {
    await svc.from('settings').update({ ebay_enabled: false }).eq('id', true);
    await Promise.all([ebay.stop(), stripe.stop()]);
  });

  it('lists on eBay, follows a price change, and a storefront sale ends the eBay listing', async () => {
    const { itemId, seller } = await thingForSale(`Paddleboard ${Date.now().toString(36)}`);
    expect((await listing(itemId)).status).toBe('pending');
    expect((await listing(itemId, 'facebook')).status).toBe('pending');

    await sync();
    const live = await listing(itemId);
    expect(live).toMatchObject({ status: 'active', goal: 'listed', last_error: null });
    expect(live.url).toBe(`https://sandbox.ebay.com/itm/${live.external_id}`);
    const offer = ebay.offerFor(itemId)!;
    expect(offer.state).toBe('PUBLISHED');
    expect(offer.body).toMatchObject({
      merchantLocationKey: 'nelson-unit',
      marketplaceId: 'EBAY_CA',
      format: 'FIXED_PRICE',
      listingDuration: 'GTC',
      pricingSummary: { price: { value: '120.00', currency: 'CAD' } },
    });
    expect(
      (ebay.items.get(itemId) as { product: { imageUrls: string[] } }).product.imageUrls[0],
    ).toMatch(/listing-photos/);
    expect(ebay.items.get(itemId)).toMatchObject({
      conditionDescription: 'Good. Scuffed at one end.',
    });

    // The owner lowers the price: the offer follows.
    await sellItem(seller, itemId, { listPrice: 11000, floorPrice: 10000 });
    expect((await listing(itemId)).status).toBe('pending');
    await sync();
    expect(ebay.offerFor(itemId)!.body).toMatchObject({
      pricingSummary: { price: { value: '110.00' } },
    });
    expect((await listing(itemId)).status).toBe('active');

    // Bought on the storefront: the eBay listing is ended at the next sync (the job runs every minute).
    await buyOnStorefront(itemId);
    expect(await listing(itemId)).toMatchObject({ goal: 'ended', status: 'pending' });
    await sync();
    expect(ebay.offerFor(itemId)!.state).toBe('ENDED');
    expect((await listing(itemId)).status).toBe('ended');
    // Facebook: staff are told to take the post down only if it was posted; this one never was.
    expect((await listing(itemId, 'facebook')).status).toBe('ended');
  });

  it('an eBay sale marks the thing sold, pulls it from the shop and is recorded once', async () => {
    const { itemId } = await thingForSale(`Bike rack ${Date.now().toString(36)}`);
    await sync();
    expect((await listing(itemId)).status).toBe('active');
    // Staff had posted it on Facebook too.
    const staff = await signedIn('staff@storage.test');
    const fb = await listing(itemId, 'facebook');
    expect(
      (
        await staff.rpc('facebook_posted', {
          p_listing_id: fb.id,
          p_url: 'https://www.facebook.com/marketplace/item/123',
        })
      ).error,
    ).toBeNull();

    ebay.orders.push(ebayOrder(itemId));
    const first = await sync();
    expect(first.orders).toBeGreaterThanOrEqual(1);
    await sync(); // the next poll sees the same order again

    const { data: orders } = await svc
      .from('orders')
      .select('channel, sale_price, channel_fees, buyer_name')
      .eq('item_id', itemId);
    expect(orders).toEqual([
      { channel: 'ebay', sale_price: 12000, channel_fees: 1560, buyer_name: 'Robin Bidder' },
    ]);
    const { data: item } = await svc.from('items').select('status').eq('id', itemId).single();
    expect(item!.status).toBe('sold');
    expect(
      (await anonClient().from('storefront_items').select('id').eq('id', itemId)).data,
    ).toEqual([]);
    expect((await listing(itemId)).status).toBe('ended');
    // The Facebook post must come down: staff get the task and a push.
    expect(await listing(itemId, 'facebook')).toMatchObject({ goal: 'ended', status: 'pending' });
    const { count } = await svc
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('item_id', itemId)
      .eq('kind', 'take_down');
    expect(count).toBeGreaterThan(0);
    expect((await staff.rpc('facebook_done', { p_listing_id: fb.id })).error).toBeNull();
    expect((await listing(itemId, 'facebook')).status).toBe('ended');
  });

  it('an eBay order for a thing that already sold elsewhere shows as a problem to fix', async () => {
    const { itemId } = await thingForSale(`Lamp ${Date.now().toString(36)}`);
    await sync();
    await buyOnStorefront(itemId);
    const late = ebayOrder(itemId);
    ebay.orders.push(late);
    await sync();
    const { data: orders } = await svc.from('orders').select('channel').eq('item_id', itemId);
    expect(orders).toEqual([{ channel: 'storefront' }]);
    const problem = await listing(itemId);
    expect(problem.status).toBe('failed');
    expect(problem.last_error).toContain(late.orderId);
  });

  it('a sync failure shows with its reason, and staff retry it', async () => {
    const { itemId } = await thingForSale(`Skis ${Date.now().toString(36)}`);
    ebay.publishError = 'The item specific Brand is missing.';
    for (let i = 0; i < 4; i++) {
      await svc
        .from('listings')
        .update({ next_attempt_at: null })
        .eq('item_id', itemId)
        .eq('channel', 'ebay');
      await sync();
    }
    const failed = await listing(itemId);
    expect(failed).toMatchObject({ status: 'failed', attempts: 4 });
    expect(failed.last_error).toContain('Brand is missing');
    expect(failed.offer_id).not.toBeNull(); // the offer eBay made is kept for the retry

    const customer = await signedIn('jordan@storage.test');
    expect((await customer.rpc('retry_listing', { p_listing_id: failed.id })).error).not.toBeNull();
    ebay.publishError = null;
    const staff = await signedIn('staff@storage.test');
    expect((await staff.rpc('retry_listing', { p_listing_id: failed.id })).error).toBeNull();
    await sync();
    expect(await listing(itemId)).toMatchObject({ status: 'active', last_error: null });
    expect(
      ebay
        .callsTo('POST', /\/sell\/inventory\/v1\/offer$/)
        .filter((c) => (c.body as { sku: string }).sku === itemId),
    ).toHaveLength(1);
  });
});
