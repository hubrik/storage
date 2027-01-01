import { randomUUID } from 'node:crypto';
import jpegJs from 'jpeg-js';
import Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addMyPhoto,
  addOwnPlace,
  addOwnThings,
  answerQuestion,
  cancelOwnThingSale,
  getMyItem,
  homeSaleOf,
  listOwnThing,
  listQuestions,
  listShopQuestions,
  bookBuyerCollection,
  createCustomer,
  getItem,
  handOver,
  moveItem,
  pullItem,
  searchShop,
  sellItem,
  sendQueueOp,
  updateMyItem,
  whichAreMine,
} from '../src';
import { addPhoto, putInShop } from './customers';
import { anonClient, API_URL, SECRET_KEY, serviceClient, signedIn } from './setup';
import { StripeStandIn } from './stripe-stand-in';

/** The seeded site. */
const SITE_ID = '10000000-0000-4000-a000-000000000002';

// Matches supabase/config.jsonc (local only).
const WEBHOOK_SECRET = 'whsec_local_stand_in';
const MAILPIT = 'http://127.0.0.1:55324';
const signer = new Stripe('sk_test_local_stand_in');
const stripe = new StripeStandIn();
const jpeg = async () => new TextEncoder().encode('jpeg').buffer as ArrayBuffer;

async function sendWebhook(event: { id: string; type: string; data: { object: unknown } }) {
  const payload = JSON.stringify({
    object: 'event',
    api_version: '2026-11-18.endive',
    created: 0,
    ...event,
  });
  const header = signer.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  const res = await fetch(`${API_URL}/functions/v1/stripe-webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': header },
    body: payload,
  });
  return res.status;
}

async function callFunction(name: string, body: unknown, key?: string) {
  const res = await fetch(`${API_URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

/** What Stripe sends when a buyer finishes paying on a storefront Checkout page. */
function paid(
  session: { id: string; amount: number; metadata: Record<string, string> },
  buyer: string,
) {
  return {
    id: `evt_${randomUUID()}`,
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
        customer_details: { name: buyer, email: `${buyer.toLowerCase()}@buyer.test`, phone: null },
      },
    },
  };
}

/** A fresh unassigned label, as if from a printed sheet. */
async function newLabel() {
  const code = Array.from(
    { length: 8 },
    () => '23456789ABCDEFGHJKMNPQRSTUVWXYZ'[Math.floor(Math.random() * 31)],
  ).join('');
  const { error } = await serviceClient().from('labels').insert({ code });
  if (error) throw error;
  return code;
}

/** A new customer with one thing for sale at $120 (lowest $100). */
async function thingForSale(title: string) {
  const staff = await signedIn('staff@storage.test');
  const email = `shop-${Date.now()}@storage.test`;
  const { profile } = await createCustomer(staff, { email, full_name: 'Sam Seller' });
  const svc = serviceClient();
  await svc.auth.admin.updateUserById(profile.id, { password: 'password123' });
  const { data: locker } = await svc.from('locations').select('id').eq('name', 'Room C').single();
  const { data: spot } = await svc
    .from('locations')
    .insert({ parent_id: locker!.id, kind: 'spot', name: `S-${Date.now().toString(36)}` })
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
  const r = await sendQueueOp(
    staff,
    { kind: 'intake', itemId, containerCode: code, ownerId: profile.id, size: 'oversized' },
    jpeg,
  );
  expect(r).toEqual({ ok: true });
  const seller = await signedIn(email);
  await updateMyItem(seller, itemId, { title, description: 'Good shape' });
  await sellItem(seller, itemId, { listPrice: 12000, floorPrice: 10000 });
  await addPhoto(itemId, 'intake', 'jpeg');
  await putInShop(itemId);
  return { itemId, ownerId: profile.id, email };
}

describe('storefront', () => {
  beforeAll(() => stripe.start());
  afterAll(() => stripe.stop());

  it('two buyers paying at the same moment: one order, one automatic refund, the owner credited', async () => {
    const title = `Canoe ${Date.now().toString(36)}`;
    const { itemId, ownerId, email } = await thingForSale(title);

    const seller = await signedIn(email);
    expect(await whichAreMine(seller, ownerId, [itemId])).toEqual(new Set([itemId]));

    // Visitors see it in the shop, without owner or location.
    const shop = await anonClient().from('storefront_items').select('*').eq('id', itemId).single();
    expect(shop.data).toMatchObject({
      title,
      price: 12000,
      category_name: 'Camping, water and sports',
      condition: 'good',
      height_cm: 200.5,
    });
    expect(Object.keys(shop.data!)).not.toContain('owner_id');

    // Its owner cannot buy it.
    const own = await seller.functions.invoke('storefront-checkout', { body: { item_id: itemId } });
    expect((own.error as { context?: Response } | null)?.context?.status).toBe(403);

    // Both open Checkout before either pays.
    const a = await callFunction('storefront-checkout', { item_id: itemId });
    const b = await callFunction('storefront-checkout', { item_id: itemId });
    expect(a.status).toBe(200);
    expect(String(a.body.url)).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    const [sa, sb] = stripe.paymentSessions.filter((s) => s.metadata.item_id === itemId);
    expect(sa?.amount).toBe(12000);
    expect(sa?.metadata.buyer_token).not.toBe(sb?.metadata.buyer_token);

    // Stripe reports both payments at once, and the first one twice.
    const results = await Promise.all([
      sendWebhook(paid(sa!, 'Ann')),
      sendWebhook(paid(sb!, 'Bo')),
      sendWebhook(paid(sa!, 'Ann')),
    ]);
    expect(results).toEqual([200, 200, 200]);

    const svc = serviceClient();
    const { data: orders } = await svc
      .from('orders')
      .select('id, status, sale_price, buyer_email')
      .eq('item_id', itemId);
    expect(orders).toHaveLength(1);
    const winner = orders![0]!.buyer_email === 'ann@buyer.test' ? sa! : sb!;
    const loser = winner === sa ? sb! : sa!;
    const refunds = stripe.callsTo('POST', '/v1/refunds');
    // A repeated report may ask again, always with the same idempotency key: one refund at Stripe.
    const loserRefunds = refunds.filter((c) => c.body.payment_intent === `pi_${loser.id}`);
    expect(loserRefunds.length).toBeGreaterThan(0);
    expect(new Set(loserRefunds.map((c) => c.idempotencyKey))).toEqual(
      new Set([`storefront-refund:${loser.id}`]),
    );
    expect(refunds.filter((c) => c.body.payment_intent === `pi_${winner.id}`)).toHaveLength(0);
    const { data: payments } = await svc
      .from('storefront_payments')
      .select('outcome, stripe_refund_id')
      .eq('item_id', itemId);
    expect(payments?.map((p) => p.outcome).sort()).toEqual(['order', 'refund']);
    expect(payments?.find((p) => p.outcome === 'refund')?.stripe_refund_id).toMatch(/^re_/);

    // Gone from the shop at once; no new Checkout for it.
    expect(
      (await anonClient().from('storefront_items').select('id').eq('id', itemId)).data,
    ).toEqual([]);
    expect((await callFunction('storefront-checkout', { item_id: itemId })).status).toBe(409);

    // The owner's credit: $120 less 30% commission.
    const { data: entries } = await svc
      .from('ledger_entries')
      .select('type, amount')
      .eq('customer_id', ownerId)
      .in('type', ['sale_credit', 'commission']);
    expect(entries?.map((e) => `${e.type} ${e.amount}`).sort()).toEqual([
      'commission 3600',
      'sale_credit -12000',
    ]);

    // The buyer's link shows the order and books a collection time.
    const order = await callFunction('storefront-order', { token: winner.metadata.buyer_token });
    expect(order.body.order).toMatchObject({ state: 'paid', title, amount: 12000 });
    const slots = order.body.slots as { window_id: string }[];
    expect(slots.length).toBeGreaterThan(0);
    const booked = await callFunction('storefront-order', {
      token: winner.metadata.buyer_token,
      window_id: slots[0]!.window_id,
    });
    expect((booked.body.order as { booking: unknown }).booking).not.toBeNull();
    const refundedView = await callFunction('storefront-order', {
      token: loser.metadata.buyer_token,
    });
    expect(refundedView.body).toMatchObject({ order: { state: 'refunded' }, slots: [] });

    // Emails go out through the mail job: receipt, owner's news, refund notice.
    expect((await callFunction('send-emails', {})).status).toBe(403);
    const sent = await callFunction('send-emails', {}, SECRET_KEY);
    expect(sent.status).toBe(200);
    const inbox = async (to: string) => {
      const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
      return ((await res.json()) as { messages: { Subject: string }[] }).messages.map(
        (m) => m.Subject,
      );
    };
    const winnerEmail = winner === sa ? 'ann@buyer.test' : 'bo@buyer.test';
    const loserEmail = winner === sa ? 'bo@buyer.test' : 'ann@buyer.test';
    expect(await inbox(winnerEmail)).toContain(`You bought ${title}`);
    expect(await inbox(email)).toContain(`${title} sold for $120.00`);
    expect(await inbox(loserEmail)).toContain(`Sorry, ${title} just sold`);
  });

  it('a thing sent from home: the address goes to its seller, and a cancelled sale is refunded', async () => {
    const email = `from-home-${Date.now()}@storage.test`;
    const svc = serviceClient();
    const made = await svc.auth.admin.createUser({
      email,
      password: 'password123',
      email_confirm: true,
      user_metadata: { full_name: 'Homer Seller' },
    });
    expect(made.error).toBeNull();
    const seller = await signedIn(email);
    const [home, itemId] = [randomUUID(), randomUUID()];
    await addOwnPlace(seller, { id: home, kind: 'site', name: 'Home', parentId: null });
    await addOwnThings(seller, home, [{ id: itemId, title: 'Snowshoes', size: 'medium' }]);
    await addMyPhoto(seller, itemId, randomUUID(), await jpeg());
    await listOwnThing(seller, itemId, {
      title: 'Snowshoes',
      description: 'Hardly used',
      category: 'outdoors',
      condition: 'good',
      price: 6000,
      shipping: 1500,
    });

    // Two buyers open Checkout, which asks where it goes and adds the shipping.
    for (let i = 0; i < 2; i++)
      expect((await callFunction('storefront-checkout', { item_id: itemId })).status).toBe(200);
    const [first, second] = stripe.paymentSessions.filter((s) => s.metadata.item_id === itemId);
    expect(first!.amount).toBe(7500);
    const opened = stripe
      .callsTo('POST', '/v1/checkout/sessions')
      .find((c) => c.body['metadata[item_id]'] === itemId);
    expect(opened!.body['shipping_address_collection[allowed_countries][0]']).toBe('CA');
    const sent = (session: typeof first, buyer: string) => {
      const event = paid(session!, buyer);
      Object.assign(event.data.object, {
        collected_information: {
          shipping_details: {
            name: buyer,
            address: {
              line1: '1 Vernon Street',
              city: 'Nelson',
              state: 'BC',
              postal_code: 'V1L 4E1',
            },
          },
        },
      });
      return sendWebhook(event);
    };
    expect(await sent(first, 'Cy')).toBe(200);
    expect(await sent(second, 'Di')).toBe(200);
    const refundsOf = (session: typeof first) =>
      stripe
        .callsTo('POST', '/v1/refunds')
        .filter((c) => c.body.payment_intent === `pi_${session!.id}`);
    // The second one paid too late.
    expect(refundsOf(second).length).toBeGreaterThan(0);
    expect(refundsOf(first)).toHaveLength(0);

    const sale = homeSaleOf(await getMyItem(seller, itemId))!;
    expect(sale).toMatchObject({ price_cents: 6000, shipping_cents: 1500, fee_cents: 600 });
    expect(sale.ship_to).toMatchObject({ name: 'Cy', city: 'Nelson', province: 'BC' });

    // The seller cannot send it after all.
    await cancelOwnThingSale(seller, sale.order_id, 'It broke.');
    expect((await callFunction('home-refunds', {})).status).toBe(403);
    expect((await callFunction('home-refunds', {}, SECRET_KEY)).status).toBe(200);
    expect((await callFunction('home-refunds', {}, SECRET_KEY)).status).toBe(200);
    expect(refundsOf(first)).toHaveLength(1);
    const order = await callFunction('storefront-order', { token: first!.metadata.buyer_token });
    expect(order.body).toMatchObject({
      order: { state: 'refunded', sending: { reason: 'It broke.' } },
      slots: [],
    });
    const { data: entries } = await svc
      .from('ledger_entries')
      .select('amount')
      .eq('customer_id', made.data.user!.id);
    expect(entries!.reduce((sum, e) => sum + e.amount, 0)).toBe(0);
  });

  it('a visitor asks about a thing: once, unseen until staff answer, and only the asker is emailed', async () => {
    const title = `Lamp ${Date.now().toString(36)}`;
    const { itemId } = await thingForSale(title);
    const asker = `asks-${Date.now()}@buyer.test`;
    const ask = { id: randomUUID(), item_id: itemId, question: 'Does it fold?', email: asker };
    expect((await callFunction('ask-question', { ...ask, question: ' ' })).status).toBe(400);
    expect((await callFunction('ask-question', ask)).status).toBe(200);
    expect((await callFunction('ask-question', ask)).status).toBe(200);
    expect(
      (await callFunction('ask-question', { ...ask, id: randomUUID(), item_id: randomUUID() }))
        .status,
    ).toBe(409);

    // Nobody but staff sees it, or who asked.
    expect(await listShopQuestions(anonClient(), itemId)).toEqual([]);
    expect((await anonClient().from('item_questions').select('id')).data ?? []).toEqual([]);
    const staff = await signedIn('staff@storage.test');
    const mine = (await listQuestions(staff)).filter((q) => q.item.id === itemId);
    expect(mine).toHaveLength(1);
    await answerQuestion(staff, ask.id, { question: 'Does it fold?', answer: 'Yes, in half.' });
    expect(await listShopQuestions(anonClient(), itemId)).toMatchObject([
      { question: 'Does it fold?', answer: 'Yes, in half.' },
    ]);
    expect((await callFunction('send-emails', {}, SECRET_KEY)).status).toBe(200);
    const res = await fetch(
      `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${asker}"`)}`,
    );
    const { messages } = (await res.json()) as { messages: { Subject: string }[] };
    expect(messages.map((m) => m.Subject)).toEqual([`Your question about ${title}`]);
  });

  it('an admin cancels an order: refunded once, credit reversed, back in the shop', async () => {
    const title = `Tent ${Date.now().toString(36)}`;
    const { itemId, ownerId } = await thingForSale(title);
    await callFunction('storefront-checkout', { item_id: itemId });
    const session = stripe.paymentSessions.find((s) => s.metadata.item_id === itemId)!;
    expect(await sendWebhook(paid(session, 'Cy'))).toBe(200);
    const svc = serviceClient();
    const { data: order } = await svc.from('orders').select('id').eq('item_id', itemId).single();

    const staff = await signedIn('staff@storage.test');
    const token = (await staff.auth.getSession()).data.session!.access_token;
    expect(
      (await callFunction('cancel-order', { order_id: order!.id, reason: 'Changed mind' }, token))
        .status,
    ).toBe(403);
    const admin = await signedIn('admin@storage.test');
    const adminToken = (await admin.auth.getSession()).data.session!.access_token;
    const first = await callFunction(
      'cancel-order',
      { order_id: order!.id, reason: 'Changed mind' },
      adminToken,
    );
    const second = await callFunction(
      'cancel-order',
      { order_id: order!.id, reason: 'Changed mind' },
      adminToken,
    );
    expect([first.status, second.status]).toEqual([200, 200]);
    const cancelRefunds = stripe
      .callsTo('POST', '/v1/refunds')
      .filter((c) => c.body.payment_intent === `pi_${session.id}`);
    expect(cancelRefunds).toHaveLength(1);

    const { data: entries } = await svc
      .from('ledger_entries')
      .select('amount')
      .eq('customer_id', ownerId)
      .in('type', ['sale_credit', 'commission']);
    expect(entries!.reduce((sum, e) => sum + e.amount, 0)).toBe(0);
    expect(
      (await anonClient().from('storefront_items').select('id').eq('id', itemId)).data,
    ).toHaveLength(1);
  });

  it('a buyer disputes a sale: nothing more is paid or handed over, and losing undoes the sale', async () => {
    const title = `Kayak ${Date.now().toString(36)}`;
    const { itemId, ownerId } = await thingForSale(title);
    await callFunction('storefront-checkout', { item_id: itemId });
    const session = stripe.paymentSessions.find((s) => s.metadata.item_id === itemId)!;
    expect(await sendWebhook(paid(session, 'Di'))).toBe(200);
    const dispute = (type: string, status: string) => ({
      id: `evt_${randomUUID()}`,
      type,
      data: {
        object: {
          id: `dp_${session.id}`,
          object: 'dispute',
          amount: 12000,
          status,
          payment_intent: `pi_${session.id}`,
          evidence_details: { due_by: 1_800_000_000 },
        },
      },
    });
    const svc = serviceClient();
    const order = async () =>
      (
        await svc
          .from('orders')
          .select('status, dispute_status, dispute_amount, dispute_due_at')
          .eq('item_id', itemId)
          .single()
      ).data!;
    const owed = async () => {
      const { data } = await svc
        .from('ledger_entries')
        .select('amount')
        .eq('customer_id', ownerId)
        .in('type', ['sale_credit', 'commission']);
      return data!.reduce((sum, e) => sum + e.amount, 0);
    };

    expect(await sendWebhook(dispute('charge.dispute.created', 'needs_response'))).toBe(200);
    expect(await order()).toMatchObject({
      status: 'paid',
      dispute_status: 'open',
      dispute_amount: 12000,
      dispute_due_at: '2027-01-15T08:00:00+00:00',
    });
    expect(await owed()).toBe(-8400);

    // The bank sides with the buyer. Stripe says so twice; the sale is undone once.
    expect(await sendWebhook(dispute('charge.dispute.closed', 'lost'))).toBe(200);
    expect(await sendWebhook(dispute('charge.dispute.closed', 'lost'))).toBe(200);
    expect(await order()).toMatchObject({ status: 'refunded', dispute_status: 'lost' });
    expect(await owed()).toBe(0);
    // Stripe took the money back itself, so we never send it a second time.
    expect(
      stripe
        .callsTo('POST', '/v1/refunds')
        .filter((c) => c.body.payment_intent === `pi_${session.id}`),
    ).toHaveLength(0);
  });

  it('a refund made in the Stripe dashboard undoes the sale', async () => {
    const title = `Skis ${Date.now().toString(36)}`;
    const { itemId, ownerId } = await thingForSale(title);
    await callFunction('storefront-checkout', { item_id: itemId });
    const session = stripe.paymentSessions.find((s) => s.metadata.item_id === itemId)!;
    expect(await sendWebhook(paid(session, 'Ed'))).toBe(200);
    const refund = {
      type: 'refund.created',
      data: {
        object: {
          id: `re_dash_${session.id}`,
          object: 'refund',
          amount: 12000,
          payment_intent: `pi_${session.id}`,
          metadata: {},
        },
      },
    };
    expect(await sendWebhook({ id: `evt_${randomUUID()}`, ...refund })).toBe(200);
    expect(await sendWebhook({ id: `evt_${randomUUID()}`, ...refund })).toBe(200);
    const svc = serviceClient();
    const { data: order } = await svc
      .from('orders')
      .select('status')
      .eq('item_id', itemId)
      .single();
    expect(order!.status).toBe('refunded');
    const { data: entries } = await svc
      .from('ledger_entries')
      .select('amount')
      .eq('customer_id', ownerId)
      .in('type', ['sale_credit', 'commission']);
    expect(entries!.reduce((sum, e) => sum + e.amount, 0)).toBe(0);
  });

  it('a buyer returns a collected thing inside the window: refunded, back in storage, relabelled', async () => {
    const title = `Canoe ${Date.now().toString(36)}`;
    const { itemId, ownerId } = await thingForSale(title);
    const svc = serviceClient();
    const { data: before } = await svc
      .from('items')
      .select('location_id')
      .eq('id', itemId)
      .single();
    await callFunction('storefront-checkout', { item_id: itemId });
    const session = stripe.paymentSessions.find((s) => s.metadata.item_id === itemId)!;
    expect(await sendWebhook(paid(session, 'Rae'))).toBe(200);
    const { data: order } = await svc
      .from('orders')
      .select('id, buyer_token')
      .eq('item_id', itemId)
      .single();

    // The buyer books a time, staff pull it and hand it over.
    const start = new Date(Date.now() + 2 * 86_400_000);
    const { data: win } = await svc
      .from('collection_windows')
      .insert({
        site_id: SITE_ID,
        starts_at: start.toISOString(),
        ends_at: new Date(start.getTime() + 7_200_000).toISOString(),
        capacity: 5,
      })
      .select()
      .single();
    await bookBuyerCollection(anonClient(), order!.buyer_token, win!.id);
    const { data: shelfLoc } = await svc
      .from('locations')
      .select('id')
      .eq('name', 'A2 collection')
      .single();
    const { data: shelf } = await svc
      .from('labels')
      .select('code')
      .eq('target_id', shelfLoc!.id)
      .is('retired_at', null)
      .single();
    const staff = await signedIn('staff@storage.test');
    const tag = await newLabel();
    await pullItem(staff, itemId, shelf!.code, tag);
    await handOver(staff, tag);

    // The buyer brings it back; an admin takes it back and refunds them.
    const admin = await signedIn('admin@storage.test');
    const adminToken = (await admin.auth.getSession()).data.session!.access_token;
    const back = await callFunction(
      'cancel-order',
      { order_id: order!.id, reason: 'Too heavy' },
      adminToken,
    );
    expect(back).toMatchObject({ status: 200, body: { status: 'refunded', returned: true } });
    expect(
      stripe
        .callsTo('POST', '/v1/refunds')
        .filter((c) => c.body.payment_intent === `pi_${session.id}`),
    ).toHaveLength(1);
    const { data: entries } = await svc
      .from('ledger_entries')
      .select('amount')
      .eq('customer_id', ownerId)
      .in('type', ['sale_credit', 'commission']);
    expect(entries!.reduce((sum, e) => sum + e.amount, 0)).toBe(0);

    // Staff give it a new label and put it back in its spot; it is the owner's again.
    const fresh = await newLabel();
    await moveItem(staff, itemId, before!.location_id!, fresh);
    const { item, history } = (await getItem(staff, itemId))!;
    expect(item.status).toBe('stored');
    expect(item.location_id).toBe(before!.location_id);
    expect(history.map((h) => h.to_status)).toContain('stored');
    const { data: mail } = await svc
      .from('emails')
      .select('subject')
      .eq('order_id', order!.id)
      .like('subject', '%was returned');
    expect(mail).toHaveLength(1);
  });

  it('listing photos are public only while a thing is for sale', async () => {
    const title = `Lamp ${Date.now().toString(36)}`;
    const { itemId } = await thingForSale(title);
    // Staff add a listing photo (owners' own photos from home are never published).
    const svc = serviceClient();
    const path = `${itemId}/${randomUUID()}.jpg`;
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    expect(
      (await svc.storage.from('item-photos').upload(path, png, { contentType: 'image/png' })).error,
    ).toBeNull();
    expect(
      (
        await svc
          .from('item_photos')
          .insert({ item_id: itemId, storage_path: path, kind: 'listing' })
      ).error,
    ).toBeNull();
    const publish = () => callFunction('publish-listing-photos', {}, SECRET_KEY);
    expect((await callFunction('publish-listing-photos', {})).status).toBe(403);
    expect((await publish()).status).toBe(200);

    const { data: shown } = await anonClient()
      .from('storefront_items')
      .select('photos')
      .eq('id', itemId)
      .single();
    // The one from intake, and this one.
    expect(shown!.photos).toHaveLength(2);
    const url = `${API_URL}/storage/v1/object/public/listing-photos/${shown!.photos[0]}`;
    expect((await fetch(url)).status).toBe(200);
    // The private original stays private.
    expect(
      (await fetch(url.replace('/listing-photos/', '/item-photos/'))).status,
    ).toBeGreaterThanOrEqual(400);

    await callFunction('storefront-checkout', { item_id: itemId });
    const session = stripe.paymentSessions.find((s) => s.metadata.item_id === itemId)!;
    expect(await sendWebhook(paid(session, 'Lu'))).toBe(200);
    expect((await publish()).status).toBe(200);
    expect((await fetch(url)).status).toBeGreaterThanOrEqual(400);
  });

  it('lists get a small copy of each photo, which goes when the photo goes', async () => {
    const title = `Sled ${Date.now().toString(36)}`;
    const { itemId } = await thingForSale(title);
    const svc = serviceClient();
    const [width, height] = [1600, 1200];
    const data = Buffer.alloc(width * height * 4, 200);
    const path = `${itemId}/${randomUUID()}.jpg`;
    const up = await svc.storage
      .from('item-photos')
      .upload(path, jpegJs.encode({ width, height, data }, 70).data, { contentType: 'image/jpeg' });
    expect(up.error).toBeNull();
    const row = await svc
      .from('item_photos')
      .insert({ item_id: itemId, storage_path: path, kind: 'listing' });
    expect(row.error).toBeNull();

    const inShop = async () => (await searchShop(anonClient(), { q: title })).items[0]!;
    // A few at a time, and other tests leave photos waiting too.
    await expect
      .poll(
        async () => {
          await callFunction('publish-listing-photos', {}, SECRET_KEY);
          return (await inShop()).small_photos;
        },
        { timeout: 60_000, interval: 500 },
      )
      .toContain(`${path}.small.jpg`);
    const thing = await inShop();
    expect(thing.photos).toContain(path);
    expect(thing.small_photos).toHaveLength(thing.photos.length);
    // The one from intake is not a real picture: lists fall back to it as it is.
    expect(thing.small_photos).toContain(thing.photos.find((p) => p !== path));

    const publicUrl = (p: string) => `${API_URL}/storage/v1/object/public/listing-photos/${p}`;
    const small = await fetch(publicUrl(`${path}.small.jpg`));
    expect(small.status).toBe(200);
    const picture = jpegJs.decode(Buffer.from(await small.arrayBuffer()));
    expect([picture.width, picture.height]).toEqual([640, 480]);

    await callFunction('storefront-checkout', { item_id: itemId });
    const session = stripe.paymentSessions.find((s) => s.metadata.item_id === itemId)!;
    expect(await sendWebhook(paid(session, 'Bo'))).toBe(200);
    expect((await callFunction('publish-listing-photos', {}, SECRET_KEY)).status).toBe(200);
    expect((await fetch(publicUrl(path))).status).toBeGreaterThanOrEqual(400);
    expect((await fetch(publicUrl(`${path}.small.jpg`))).status).toBeGreaterThanOrEqual(400);
  }, 90_000);

  it('owners get a private small copy of each photo, for sale or not', async () => {
    const { itemId } = await thingForSale(`Chest ${Date.now().toString(36)}`);
    const svc = serviceClient();
    const [width, height] = [1200, 1600];
    const data = Buffer.alloc(width * height * 4, 120);
    const path = `${itemId}/${randomUUID()}.jpg`;
    const bytes = jpegJs.encode({ width, height, data }, 70).data;
    const photos = svc.storage.from('item-photos');
    expect((await photos.upload(path, bytes, { contentType: 'image/jpeg' })).error).toBeNull();
    // A door photo never goes to the shop.
    const row = await svc
      .from('item_photos')
      .insert({ item_id: itemId, storage_path: path, kind: 'door_verification' });
    expect(row.error).toBeNull();
    const thumb = async () =>
      (await svc.from('item_photos').select('thumb_path').eq('storage_path', path).single()).data!
        .thumb_path;
    await expect
      .poll(
        async () => {
          await callFunction('publish-listing-photos', {}, SECRET_KEY);
          return thumb();
        },
        { timeout: 60_000, interval: 500 },
      )
      .toBe(`${path}.small.jpg`);
    const small = await photos.download(`${path}.small.jpg`);
    const picture = jpegJs.decode(Buffer.from(await small.data!.arrayBuffer()));
    expect([picture.width, picture.height]).toEqual([480, 640]);
    // Nobody can open it without a link of their own.
    const open = `${API_URL}/storage/v1/object/public`;
    for (const bucket of ['item-photos', 'listing-photos'])
      expect((await fetch(`${open}/${bucket}/${path}.small.jpg`)).status).toBeGreaterThanOrEqual(
        400,
      );
  }, 90_000);

  it('a caller opening many checkouts is slowed down', async () => {
    const ip = `203.0.113.${Math.floor(Math.random() * 250) + 1}, ${Date.now()}`;
    const open = () =>
      fetch(`${API_URL}/functions/v1/storefront-checkout`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
        body: JSON.stringify({ item_id: randomUUID() }),
      }).then((r) => r.status);
    const statuses: number[] = [];
    for (let i = 0; i < 61; i++) statuses.push(await open());
    expect(statuses.slice(0, 60).every((s) => s === 409)).toBe(true); // no such thing for sale
    expect(statuses[60]).toBe(429);
  });
});
