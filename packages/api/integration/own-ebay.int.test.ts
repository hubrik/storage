// A customer connects their own eBay account, puts a thing at home up for sale there, and it sells.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  addOwnPlace,
  addOwnThings,
  connectOwnEbay,
  disconnectOwnEbay,
  ebayCategories,
  ebayQuestions,
  finishOwnEbay,
  getMyItem,
  getOwnEbay,
  getOwnEbayListing,
  listOnOwnEbay,
  postedOn,
  sellOwnThing,
  takeOffOwnEbay,
  undoOwnSale,
  type ForEbay,
} from '../src';
import { newCustomer } from './customers';
import { EbayStandIn } from './ebay-stand-in';
import { API_URL, SECRET_KEY, serviceClient, signedIn } from './setup';

const ebay = new EbayStandIn();
const svc = serviceClient();
beforeAll(() => ebay.start());
afterAll(() => ebay.stop());

const terms: ForEbay = {
  title: 'IKEA desk lamp',
  description: 'Works well.\nA <small> scratch.',
  price: 4500,
  mail: 1500,
  pickup: true,
  postalCode: 'v1l4j5',
  categoryId: '112581',
  answers: { Brand: 'IKEA', Type: 'Desk Lamp' },
};

async function sync() {
  // As if the last look was a while ago.
  await svc
    .from('own_ebay_accounts')
    .update({ checked_at: null })
    .not('profile_id', 'is', null)
    .throwOnError();
  const res = await fetch(`${API_URL}/functions/v1/own-ebay-sync`, {
    method: 'POST',
    headers: { authorization: `Bearer ${SECRET_KEY}` },
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { sold: number; ended: number; failed: number };
}

/** Someone with the plan and things at home that have a photo. */
async function seller(name: string, things = 1) {
  const me = await newCustomer(name);
  await svc
    .from('profiles')
    .update({ home_unlimited: true, own_places: true })
    .eq('id', me.id)
    .throwOnError();
  const home = randomUUID();
  await addOwnPlace(me.db, { id: home, kind: 'site', name: 'Home', parentId: null });
  const ids = Array.from({ length: things }, () => randomUUID());
  await addOwnThings(
    me.db,
    home,
    ids.map((id) => ({ id, title: 'Desk lamp', brand: 'ikea', size: 'small' as const })),
  );
  for (const id of ids) {
    const path = `${id}/${randomUUID()}.jpg`;
    await svc.storage.from('item-photos').upload(path, Buffer.from('x'), {
      contentType: 'image/jpeg',
    });
    await svc
      .from('item_photos')
      .insert({ item_id: id, storage_path: path, kind: 'intake' })
      .throwOnError();
  }
  return { ...me, home, ids };
}
async function connect(db: Awaited<ReturnType<typeof seller>>['db'], from: 'app' | 'web' = 'web') {
  const url = new URL(await connectOwnEbay(db, from));
  const state = url.searchParams.get('state')!;
  expect(state.startsWith(`${from}.`)).toBe(true);
  return finishOwnEbay(db, { code: 'v^1.1#code', state });
}
const paid = (orderId: string, sku: string, value: string) => ({
  orderId,
  orderPaymentStatus: 'PAID',
  cancelStatus: { cancelState: 'NONE_REQUESTED' },
  buyer: { username: 'someone' },
  lineItems: [{ sku, lineItemCost: { value, currency: 'CAD' }, total: { value: '99.00' } }],
});

it('is connected by the person who asked, with the plan', async () => {
  const [ana, bo] = [await seller('Ana'), await newCustomer('Bo')];
  await expect(connectOwnEbay(bo.db, 'web')).rejects.toThrow('Unlimited plan');
  const url = new URL(await connectOwnEbay(ana.db, 'app'));
  expect(url.pathname).toBe('/oauth2/authorize');
  expect(url.search).toContain('sell.inventory%20');
  const state = url.searchParams.get('state')!;
  await expect(finishOwnEbay(bo.db, { code: 'c', state })).rejects.toThrow('Try again');
  expect(await finishOwnEbay(ana.db, { code: 'c', state })).toBe('stand_in_seller');
  await expect(finishOwnEbay(ana.db, { code: 'c', state })).rejects.toThrow('Try again');
  expect(await getOwnEbay(ana.db)).toEqual({
    possible: true,
    account: { username: 'stand_in_seller', postal_code: null, must_reconnect: false },
  });
  // Nobody else sees it, and nobody at all sees what lets us in.
  expect((await getOwnEbay(bo.db)).account).toBeNull();
  const staff = await signedIn('admin@storage.test');
  expect((await staff.from('own_ebay_accounts').select('username')).data).toEqual([]);
  expect((await ana.db.rpc('own_ebay_token', { p_user: ana.id })).error?.code).toBe('42501');

  await disconnectOwnEbay(ana.db);
  expect((await getOwnEbay(ana.db)).account).toBeNull();
  expect(ebay.callsTo('POST', /\/token\/revoke$/)).toHaveLength(1);
});

it('puts a thing up for sale, changes it, and notices that it sold', async () => {
  const cat = await seller('Cat');
  const [id] = cat.ids as [string];
  await expect(ebayCategories(cat.db, id, 'lamp')).rejects.toThrow('Connect your eBay');
  await connect(cat.db);
  expect((await ebayCategories(cat.db, id, 'Desk lamp'))[0]).toEqual({
    id: '112581',
    name: 'Lamps',
    within: 'Home & Garden › Lamps, Lighting & Ceiling Fans',
  });
  expect(await ebayQuestions(cat.db, id, '112581')).toEqual([
    { name: 'Brand', answer: 'IKEA', options: ['IKEA', 'Unbranded'], free: true },
    { name: 'Type', answer: '', options: ['Desk Lamp', 'Floor Lamp'], free: false },
  ]);

  await expect(listOnOwnEbay(cat.db, id, { ...terms, postalCode: '90210' })).rejects.toThrow('V1L');
  await expect(listOnOwnEbay(cat.db, id, { ...terms, mail: null, pickup: false })).rejects.toThrow(
    'how the buyer gets it',
  );
  ebay.optedIn = false;
  await expect(listOnOwnEbay(cat.db, id, terms)).rejects.toThrow('can take a day');
  ebay.optedIn = true;
  ebay.publishError = 'The item specific Type is missing.';
  await expect(listOnOwnEbay(cat.db, id, terms)).rejects.toThrow('eBay says: The item specific');
  ebay.publishError = null;
  expect(await getOwnEbayListing(cat.db, id)).toBeNull();

  const listing = await listOnOwnEbay(cat.db, id, terms);
  expect(ebay.items.get(id)).toMatchObject({
    condition: 'USED_EXCELLENT',
    product: {
      title: 'IKEA desk lamp',
      description: 'Works well.<br>A &lt;small&gt; scratch.',
      imageUrls: [expect.stringContaining('i.ebayimg.com')],
      aspects: { Brand: ['IKEA'], Type: ['Desk Lamp'] },
    },
  });
  expect(ebay.offerFor(id)?.body).toMatchObject({
    merchantLocationKey: 'storist-v1l4j5',
    pricingSummary: { price: { value: '45.00', currency: 'CAD' } },
    listingPolicies: { shippingCostOverrides: [{ shippingCost: { value: '15.00' } }] },
  });
  expect(await getOwnEbayListing(cat.db, id)).toMatchObject({ listing_id: listing, state: 'live' });
  expect(postedOn(await getMyItem(cat.db, id))).toBe('eBay');
  expect((await getOwnEbay(cat.db)).account?.postal_code).toBe('V1L 4J5');

  // Again changes the same listing, and makes no second set of rules.
  expect(await listOnOwnEbay(cat.db, id, { ...terms, price: 4000 })).toBe(listing);
  expect(ebay.rules.fulfillment!.filter((r) => r.name === 'STOR.IST mail or pickup')).toHaveLength(
    1,
  );
  expect(
    ebay.callsTo('POST', new RegExp(`offer/${ebay.offerFor(id)!.offerId}/publish`)),
  ).toHaveLength(2);

  const order = randomUUID();
  ebay.orders.push(paid(order, id, '40.00'));
  expect(await sync()).toMatchObject({ sold: 1, failed: 0 });
  const item = await getMyItem(cat.db, id);
  expect(item).toMatchObject({ status: 'handed_over', posts: [] });
  expect(item.own_sale).toMatchObject({ price_cents: 4000, site: { name: 'eBay' } });
  expect(await getOwnEbayListing(cat.db, id)).toBeNull();
  const notes = await svc.from('notifications').select('title, body').eq('user_id', cat.id);
  expect(notes.data).toEqual([
    { title: 'Sold on eBay', body: expect.stringContaining('sold for $40.00.') },
  ]);

  // The same order is not a second sale, also when the first fell through.
  await undoOwnSale(cat.db, id);
  expect(await sync()).toMatchObject({ sold: 0 });
  expect((await getMyItem(cat.db, id)).status).toBe('stored');
  ebay.orders.length = 0;
});

it('comes off when asked, or when it sells elsewhere', async () => {
  const dee = await seller('Dee', 3);
  const [one, two, three] = dee.ids as [string, string, string];
  await connect(dee.db);
  for (const id of dee.ids) await listOnOwnEbay(dee.db, id, { ...terms, mail: null });
  await takeOffOwnEbay(dee.db, one);
  expect(ebay.offerFor(one)?.state).toBe('ENDED');
  expect(postedOn(await getMyItem(dee.db, one))).toBe('');

  await sellOwnThing(dee.db, two, { price: 3000, site: { marketplace: 'kijiji' } });
  expect(await getOwnEbayListing(dee.db, two)).toMatchObject({ state: 'ending' });
  expect(await sync()).toMatchObject({ ended: 1, failed: 0 });
  expect(ebay.offerFor(two)?.state).toBe('ENDED');
  expect(postedOn(await getMyItem(dee.db, two))).toBe('');

  // Sold in both places at once: they are told.
  await sellOwnThing(dee.db, three, { price: 3000, site: { marketplace: 'kijiji' } });
  ebay.orders.push(paid(randomUUID(), three, '45.00'));
  expect(await sync()).toMatchObject({ sold: 1, ended: 0 });
  const notes = await svc.from('notifications').select('title').eq('user_id', dee.id);
  expect(notes.data).toEqual([{ title: 'Sold on eBay as well' }]);
  expect((await getMyItem(dee.db, three)).own_sale).toMatchObject({ site: { name: 'Kijiji' } });
  ebay.orders.length = 0;

  // Back on eBay afterwards.
  await listOnOwnEbay(dee.db, one, terms);
  expect(ebay.offerFor(one)?.state).toBe('PUBLISHED');
});

it('asks to connect again when eBay does not let us in', async () => {
  const eve = await seller('Eve');
  await connect(eve.db);
  ebay.refused = true;
  await expect(listOnOwnEbay(eve.db, eve.ids[0]!, terms)).rejects.toThrow('connect again');
  expect((await getOwnEbay(eve.db)).account?.must_reconnect).toBe(true);
  ebay.refused = false;
  await connect(eve.db);
  expect((await getOwnEbay(eve.db)).account?.must_reconnect).toBe(false);
});

it('forgets an account that was closed at eBay', async () => {
  const notices = `${API_URL}/functions/v1/ebay-notices`;
  const asked = await fetch(`${notices}?challenge_code=abc`);
  // SHA-256 of the question, our token and our address, in that order (supabase/config.jsonc).
  const { createHash } = await import('node:crypto');
  const answer = createHash('sha256')
    .update('abc' + 'local_stand_in_notice_token_0123456789' + notices)
    .digest('hex');
  expect(await asked.json()).toEqual({ challengeResponse: answer });

  ebay.seller = { userId: `closing-${randomUUID()}`, username: `closing_${randomUUID()}` };
  const fay = await seller('Fay');
  await connect(fay.db);
  const message = ebay.signed({
    metadata: { topic: 'MARKETPLACE_ACCOUNT_DELETION', schemaVersion: '1.0', deprecated: false },
    notification: { notificationId: '1', data: { ...ebay.seller, eiasToken: 'x' } },
  });
  const send = (body: string, signature: string) =>
    fetch(notices, { method: 'POST', body, headers: { 'x-ebay-signature': signature } });
  expect((await send(message.body.replace('closing', 'other'), message.signature)).status).toBe(
    412,
  );
  expect((await send(message.body, 'nonsense')).status).toBe(412);
  expect((await getOwnEbay(fay.db)).account).not.toBeNull();
  expect((await send(message.body, message.signature)).status).toBe(200);
  expect((await getOwnEbay(fay.db)).account).toBeNull();
});
