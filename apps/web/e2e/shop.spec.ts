import { createHmac, randomUUID } from 'node:crypto';
import { execSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import {
  bookBuyerCollection,
  createCustomer,
  createStorageClient,
  handOver,
  listItem,
  pullItem,
  saveListingDetails,
  sellItem,
  sendQueueOp,
  updateMyItem,
  type StorageClient,
} from '@storage/api';
import type { ItemCondition } from '@storage/core';
import { StripeStandIn } from '../../../packages/api/integration/stripe-stand-in';
import { signIn } from './auth';

/** The seeded site. */
const SITE_ID = '10000000-0000-4000-a000-000000000002';

// Local only: matches supabase/config.jsonc.
const WEBHOOK_SECRET = 'whsec_local_stand_in';
const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; PUBLISHABLE_KEY: string; SECRET_KEY: string };
const stripe = new StripeStandIn();

async function as(email: string): Promise<StorageClient> {
  const db = createStorageClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false },
  });
  const { error } = await db.auth.signInWithPassword({ email, password: 'password123' });
  if (error) throw error;
  return db;
}

/** A picture bigger than the shop needs, as a phone would take it. */
async function picture(page: Page) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 2400;
    canvas.height = 1800;
    const draw = canvas.getContext('2d')!;
    draw.fillStyle = '#2f6f57';
    draw.fillRect(0, 0, 2400, 1800);
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  return { name: 'board.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}

/** A fresh household selling one thing at $45. Staff have not checked it yet. */
async function thingForSale(title: string, listPrice = 4500): Promise<string> {
  const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const staff = await as('staff@storage.test');
  const email = `shop-e2e-${Date.now()}@storage.test`;
  const { profile } = await createCustomer(staff, { email, full_name: 'Shay Seller' });
  await svc.auth.admin.updateUserById(profile.id, { password: 'password123' });
  const { data: locker } = await svc.from('locations').select('id').eq('name', 'Room C').single();
  const { data: spot } = await svc
    .from('locations')
    .insert({ parent_id: locker!.id, kind: 'spot', name: `E-${Date.now().toString(36)}` })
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
  const sent = await sendQueueOp(
    staff,
    { kind: 'intake', itemId, containerCode: code, ownerId: profile.id, size: 'oversized' },
    async () => new TextEncoder().encode('jpeg').buffer as ArrayBuffer,
  );
  expect(sent).toEqual({ ok: true });
  const seller = await as(email);
  await updateMyItem(seller, itemId, { title, description: 'Light and sturdy.' });
  await sellItem(seller, itemId, { listPrice, floorPrice: 4000 });
  return itemId;
}

/** Staff check it and put it in the shop, as the back office does. */
async function putInShop(
  itemId: string,
  title: string,
  condition: ItemCondition = 'good',
  photo: Uint8Array = new TextEncoder().encode('jpeg'),
) {
  const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const path = `${itemId}/${randomUUID()}.jpg`;
  const up = await svc.storage
    .from('item-photos')
    .upload(path, photo, { contentType: 'image/jpeg' });
  if (up.error) throw up.error;
  await svc.from('item_photos').insert({ item_id: itemId, storage_path: path, kind: 'intake' });
  const staff = await as('staff@storage.test');
  await saveListingDetails(staff, itemId, {
    title,
    description: 'Light and sturdy.',
    category: 'outdoors',
    kind: null,
    brand: '',
    model: '',
    color: '',
    condition,
    condition_note: '',
    width_cm: null,
    depth_cm: null,
    height_cm: null,
  });
  await listItem(staff, itemId);
}

/** Stripe telling us a Checkout session was paid, signed the way Stripe signs it. */
async function stripeSaysPaid(session: {
  id: string;
  amount: number;
  metadata: Record<string, string>;
}) {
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
        customer_details: { name: 'Pat Buyer', email: 'pat@buyer.test', phone: '250-555-0199' },
      },
    },
  });
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', WEBHOOK_SECRET).update(`${t}.${payload}`).digest('hex');
  const res = await fetch(`${status.API_URL}/functions/v1/stripe-webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': `t=${t},v1=${v1}` },
    body: payload,
  });
  expect(res.status).toBe(200);
}

test.describe('the shop', () => {
  test.beforeAll(() => stripe.start());
  test.afterAll(() => stripe.stop());

  test('staff check a thing before it is in the shop; a visitor asks about it and reads the answer', async ({
    page,
    browser,
  }) => {
    test.slow();
    const title = `Camp table ${Date.now().toString(36)}`;
    const itemId = await thingForSale(title);
    await page.goto(`/items/${itemId}`);
    await expect(page.getByRole('heading', { name: 'This is not for sale' })).toBeVisible();

    const context = await browser.newContext();
    const office = await context.newPage();
    await signIn(office, 'admin@storage.test', '/admin/to-list');
    const row = office.getByRole('link', { name: new RegExp(title) });
    await expect(row).toContainText('Needs a shop photo, a category, its condition');
    await row.click();
    await office.getByLabel('Notes for buyers').fill('Folds flat.');
    await office.getByLabel('Width').fill('120');
    // Something is missing: it says what, and nothing typed is lost.
    await office.getByRole('button', { name: 'Put it in the shop' }).click();
    await expect(office.getByText('Pick a category first (The rest is saved.)')).toBeVisible();
    await expect(office.getByLabel('Width')).toHaveValue('120');
    await office.getByLabel('Category').selectOption({ label: 'Camping, water and sports' });
    await office.getByRole('radio', { name: /^Good/ }).check();
    await office.getByLabel('Marks, faults and missing parts').fill('One leg is scratched.');
    await office.getByLabel('Brand, if it has one').fill('Acme');
    for (const n of [1, 2]) {
      await office.getByLabel('Shop photo', { exact: true }).setInputFiles(await picture(office));
      await expect(office.getByAltText(`Shop photo ${n}`)).toBeVisible();
    }
    // Adding a photo refreshes the page; what was typed is still there.
    await expect(office.getByLabel('Brand, if it has one')).toHaveValue('Acme');
    await office.getByRole('button', { name: 'Put it in the shop' }).click();
    await expect(office.getByText('It is in the shop. See it')).toBeVisible();

    await page.goto('/shop');
    await expect(page.getByRole('link', { name: new RegExp(title) })).toContainText('Good');
    await page.getByRole('link', { name: new RegExp(title) }).click();
    await expect(page.getByText('Condition: good')).toBeVisible();
    await expect(page.getByText('One leg is scratched.')).toBeVisible();
    await expect(page.getByText('120 cm wide (47 in)')).toBeVisible();

    // The photos go public with the next sync (every minute; here at once). They open full screen,
    // by keyboard too.
    const synced = await fetch(`${status.API_URL}/functions/v1/sync-listings`, {
      method: 'POST',
      headers: { apikey: status.SECRET_KEY, authorization: `Bearer ${status.SECRET_KEY}` },
    });
    expect(synced.status).toBe(200);
    await page.reload();
    await page.getByRole('button', { name: 'Show photo 2' }).click();
    const open = page.getByRole('button', { name: /Look closer/ });
    await open.focus();
    await page.keyboard.press('Enter');
    const viewer = page.getByRole('dialog', { name: `Photos of ${title}` });
    await expect(viewer.getByRole('button', { name: 'Close' })).toBeFocused();
    await expect(viewer.getByText('Photo 2 of 2')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(viewer.getByText('Photo 1 of 2')).toBeVisible();
    await viewer.getByRole('button', { name: 'Zoom in' }).click();
    await expect(viewer.getByRole('button', { name: 'Zoom out' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(viewer).toBeHidden();
    await expect(open).toBeFocused();

    await page.getByLabel('Your question').fill('Call me on 250-555-0100. Does it fold?');
    await page.getByLabel(/^Your email/).fill('not an email');
    await page.getByRole('button', { name: 'Send question' }).click();
    await expect(page.getByText('That email does not look right')).toBeVisible();
    await page.getByLabel(/^Your email/).fill('');
    await page.getByRole('button', { name: 'Send question' }).click();
    await expect(page.getByText(/^Thanks\. Your question shows here once/)).toBeVisible();

    // Staff take the phone number out, and answer.
    await office.goto('/admin');
    await office.getByRole('link', { name: /to answer$/ }).click();
    const asked = office.getByRole('listitem').filter({ hasText: title });
    await asked.getByLabel('Question').fill('Does it fold?');
    await asked.getByLabel('Our answer').fill('Yes, it folds in half.');
    await asked.getByRole('button', { name: 'Publish the answer' }).click();
    // Other answers may be on the page already, so wait for this one.
    await expect(
      office.getByRole('region', { name: 'Answered' }).getByText(`${title}:`),
    ).toBeVisible();
    await page.reload();
    await expect(page.getByText('Yes, it folds in half.')).toBeVisible();
    await expect(page.getByText('250-555-0100')).toHaveCount(0);
    await context.close();
  });

  test('a visitor searches, narrows it down and shares the link; lists load small photos', async ({
    page,
  }) => {
    test.slow();
    // One word that only these two have.
    const word = `zq${Date.now().toString(36)}`;
    const [red, blue] = [`Red kayak ${word}`, `Blue kayak ${word}`];
    const redId = await thingForSale(red, 9000);
    const jpeg = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 1600;
      canvas.height = 1200;
      const draw = canvas.getContext('2d')!;
      draw.fillStyle = '#a33';
      draw.fillRect(0, 0, 1600, 1200);
      return canvas.toDataURL('image/jpeg', 0.7).split(',')[1]!;
    });
    await putInShop(redId, red, 'worn', Buffer.from(jpeg, 'base64'));
    await putInShop(await thingForSale(blue, 4500), blue, 'like_new');
    const link = (title: string) => page.getByRole('link', { name: new RegExp(title) });
    const things = page.getByRole('link', { name: new RegExp(word) });

    // The shop's first page has the filters too.
    await page.goto('/shop');
    await page.getByLabel('From').fill('89');
    await page.getByLabel('To', { exact: true }).fill('91');
    await page.getByRole('checkbox', { name: /^Worn/ }).check();
    await page.getByRole('button', { name: 'Show results' }).click();
    await expect(page).toHaveURL(/\/search\?.*condition=worn/);
    await expect(link(red)).toBeVisible();
    await expect(link(blue)).toHaveCount(0);

    await page.goto('/shop');
    await page.getByRole('searchbox', { name: 'Search the shop' }).fill(word);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page.getByRole('heading', { name: `Results for “${word}”` })).toBeVisible();
    await expect(page.getByText('2 things', { exact: true })).toBeVisible();

    await page.getByLabel('Sort by').selectOption('Lowest price');
    await page.getByRole('button', { name: 'Show results' }).click();
    await expect(page).toHaveURL(/sort=price_low/);
    await expect(things.first()).toContainText('Blue');
    await page.getByRole('checkbox', { name: /^Worn/ }).check();
    await page.getByRole('button', { name: 'Show results' }).click();
    await expect(page.getByText('1 thing', { exact: true })).toBeVisible();
    await expect(link(red)).toBeVisible();
    await expect(link(blue)).toHaveCount(0);

    // Someone else opens the link: the same things and the same choices.
    await page.goto(page.url());
    await expect(link(red)).toBeVisible();
    await expect(link(blue)).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: /^Worn/ })).toBeChecked();
    await page.getByRole('link', { name: 'Remove: Worn' }).click();
    await expect(link(blue)).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /^Worn/ })).not.toBeChecked();

    // On a phone the filters wait behind a button.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByLabel('From')).toBeHidden();
    await page.getByRole('button', { name: 'Filters and sorting' }).click();
    await page.getByLabel('From').fill('1000');
    await page.getByRole('button', { name: 'Show results' }).click();
    await expect(page.getByRole('heading', { name: 'Nothing fits all of that' })).toBeVisible();
    await page.getByRole('link', { name: 'Clear all filters' }).click();
    await expect(link(red)).toBeVisible();
    await page.goto('/search?q=qqxxqqxxqq');
    await expect(page.getByRole('heading', { name: 'We don’t have that right now' })).toBeVisible();

    // Lists never load the full photo once the small one is made, a couple at a time.
    const photo = link(red).locator('img');
    await expect(async () => {
      await fetch(`${status.API_URL}/functions/v1/publish-listing-photos`, {
        method: 'POST',
        headers: { authorization: `Bearer ${status.SECRET_KEY}` },
      });
      await page.goto(`/search?q=${word}`);
      await expect(photo).toHaveAttribute('src', /\.small\.jpg$/, { timeout: 2_000 });
    }).toPass({ timeout: 60_000 });
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(640);

    // The button on the photo opens it large, with a way to the thing's own page.
    await page.getByRole('button', { name: `Look at the photo of ${red}` }).click();
    const viewer = page.getByRole('dialog', { name: `Photos of ${red}` });
    await expect(viewer).toBeVisible();
    await viewer.getByRole('link', { name: 'See details' }).click();
    await expect(page.getByRole('heading', { name: red, level: 1 })).toBeVisible();

    // A tap anywhere else on the photo goes straight there.
    await page.goBack();
    await photo.click();
    await expect(page.getByRole('heading', { name: red, level: 1 })).toBeVisible();
    await expect(viewer).toHaveCount(0);
  });

  test('a visitor buys a thing, it leaves the shop, they book a collection time', async ({
    page,
    browser,
  }) => {
    const title = `Camp chair ${Date.now().toString(36)}`;
    const itemId = await thingForSale(title);
    await putInShop(itemId, title);
    // Never leave this machine: Stripe's page is stubbed.
    await page.route('https://checkout.stripe.com/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<title>Stripe test checkout</title><h1>Pay</h1>',
      }),
    );

    await page.goto('/shop');
    await expect(page.getByRole('heading', { name: 'Local finds from Nelson' })).toBeVisible();
    await page.getByRole('link', { name: new RegExp(title) }).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await expect(page).toHaveTitle(new RegExp(title));
    // The return period comes from Settings (14 days in the seed).
    await expect(
      page.getByText('Return it within 14 days of collecting it for a full refund.'),
    ).toBeVisible();
    await expect(page.getByText(/Returns within 14 days of collecting\./)).toBeVisible();
    const jsonLd = JSON.parse(
      (await page.locator('script[type="application/ld+json"]').textContent()) ?? '{}',
    );
    expect(jsonLd).toMatchObject({
      '@type': 'Product',
      name: title,
      category: 'Camping, water and sports',
      offers: { price: '45.00', priceCurrency: 'CAD' },
    });

    await page.getByRole('button', { name: 'Buy for $45' }).click();
    await expect(page).toHaveURL(/^https:\/\/checkout\.stripe\.com\//);
    const session = stripe.paymentSessions.find((s) => s.metadata.item_id === itemId)!;
    expect(session.amount).toBe(4500);
    await stripeSaysPaid(session);

    await page.goto(`/orders/${session.metadata.buyer_token}?paid=1`);
    await expect(page.getByRole('heading', { name: 'Thanks, Pat!' })).toBeVisible();
    await expect(page.getByText(`You paid $45 for ${title}`)).toBeVisible();
    await expect(
      page.getByText(/You can return it within 14 days of collecting it\./),
    ).toBeVisible();
    await page.getByRole('radio').first().check();
    await page.getByRole('button', { name: 'Book this time' }).click();
    await expect(page.getByText('Booked. See you then.')).toBeVisible();
    await expect(page.getByText(/^Booked: /)).toBeVisible();

    // Gone from the shop at once.
    await page.goto('/shop');
    await expect(page.getByRole('link', { name: new RegExp(title) })).toHaveCount(0);
    await page.goto(`/items/${itemId}`);
    await expect(page.getByRole('heading', { name: 'This one has sold' })).toBeVisible();
    await expect(page.getByText(`${title} found a new home.`)).toBeVisible();

    // Staff see the order to collect.
    const context = await browser.newContext();
    const admin = await context.newPage();
    await signIn(admin, 'admin@storage.test', '/admin/orders');
    const row = admin.getByRole('row', { name: new RegExp(title) });
    await expect(row).toContainText('To collect');
    await expect(row).toContainText('Pat Buyer');
    await context.close();
  });

  test('a buyer returns a collected thing: an admin takes it back, staff put it away', async ({
    page,
  }) => {
    const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
      auth: { persistSession: false },
    });
    const newLabel = async () => {
      const code = Array.from(
        { length: 8 },
        () => '23456789ABCDEFGHJKMNPQRSTUVWXYZ'[Math.floor(Math.random() * 31)],
      ).join('');
      await svc.from('labels').insert({ code });
      return code;
    };
    const title = `Paddle board ${Date.now().toString(36)}`;
    const itemId = await thingForSale(title);
    await putInShop(itemId, title);
    const { data: item } = await svc.from('items').select('location_id').eq('id', itemId).single();
    const { data: spotLabel } = await svc
      .from('labels')
      .select('code')
      .eq('target_id', item!.location_id!)
      .single();

    // Bought, collected and handed over (set up through the API).
    const checkout = await fetch(`${status.API_URL}/functions/v1/storefront-checkout`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ item_id: itemId }),
    });
    expect(checkout.status).toBe(200);
    const session = stripe.paymentSessions.find((s) => s.metadata.item_id === itemId)!;
    await stripeSaysPaid(session);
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
    const anon = createStorageClient(status.API_URL, status.PUBLISHABLE_KEY, {
      auth: { persistSession: false },
    });
    await bookBuyerCollection(anon, session.metadata.buyer_token!, win!.id);
    const { data: shelf } = await svc
      .from('locations')
      .select('id')
      .eq('name', 'A2 collection')
      .single();
    const { data: shelfLabel } = await svc
      .from('labels')
      .select('code')
      .eq('target_id', shelf!.id)
      .is('retired_at', null)
      .single();
    const staff = await as('staff@storage.test');
    const tag = await newLabel();
    await pullItem(staff, itemId, shelfLabel!.code, tag);
    await handOver(staff, tag);

    // The admin takes it back.
    await signIn(page, 'admin@storage.test', '/admin/orders');
    const row = page.getByRole('row', { name: new RegExp(title) });
    await expect(row).toContainText('Collected');
    await row.getByLabel(`Why the buyer returned ${title}`).fill('Too big for the car');
    await row.getByRole('button', { name: 'Take back and refund' }).click();
    await expect(row).toContainText('Returned');
    await expect(row).toContainText('Too big for the car');

    // Staff put it away with a new label; it is stored again.
    await row.getByRole('link', { name: /Put it back in storage/ }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/inventory/${itemId}$`));
    await expect(page.getByRole('heading', { name: 'Put back in storage' })).toBeVisible();
    await page.getByLabel('Bin, locker or spot label').fill(spotLabel!.code.toLowerCase());
    await page.getByLabel('New label for the thing (for a locker or spot)').fill(await newLabel());
    await page.getByLabel('New photo of it').setInputFiles(await picture(page));
    // A wrong code after the photo went up: the second try does not add it twice.
    await page.getByLabel('Bin, locker or spot label').fill('22222222');
    await page.getByRole('button', { name: 'Put back' }).click();
    await expect(
      page.getByText('Scan a bin, locker or spot label. The photo is saved.'),
    ).toBeVisible();
    await page.getByLabel('Bin, locker or spot label').fill(spotLabel!.code.toLowerCase());
    await page.getByLabel('New label for the thing (for a locker or spot)').fill(await newLabel());
    await page.getByRole('button', { name: 'Put back' }).click();
    await expect(page.getByText(/on Room C · label [A-Z0-9]{8}/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Put back in storage' })).toHaveCount(0);
    const { data: after } = await svc
      .from('items')
      .select('status, location_id')
      .eq('id', itemId)
      .single();
    expect(after).toEqual({ status: 'stored', location_id: item!.location_id });

    // One more from the item page. Both are shop photos, shrunk to 1600 px.
    await expect(page.getByText('Shop photo', { exact: true })).toHaveCount(2);
    await page.getByLabel('Shop photo', { exact: true }).setInputFiles(await picture(page));
    await expect(page.getByText(/Photo added\. It shows in the shop once/)).toBeVisible();
    await expect(page.getByText('Shop photo', { exact: true })).toHaveCount(3);
    const { data: photos } = await svc
      .from('item_photos')
      .select('kind, storage_path')
      .eq('item_id', itemId)
      .order('created_at');
    expect(photos!.map((p) => p.kind)).toEqual(['intake', 'listing', 'listing']);
    const file = await svc.storage.from('item-photos').download(photos![1]!.storage_path);
    expect(file.data?.type).toBe('image/jpeg');
    const width = await page.getByAltText('Shop photo 2').evaluate(async (img) => {
      await (img as HTMLImageElement).decode();
      return (img as HTMLImageElement).naturalWidth;
    });
    expect(width).toBe(1600);
  });

  test('search engines get a sitemap of things for sale and no private pages', async ({
    request,
  }) => {
    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).toContain('/items/');
    const robots = await (await request.get('/robots.txt')).text();
    expect(robots).toContain('Disallow: /admin');
    expect(robots).toContain('Disallow: /orders/');
  });
});
