import { createHmac, randomUUID } from 'node:crypto';
import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import {
  createCustomer,
  createStorageClient,
  sellItem,
  sendQueueOp,
  updateMyItem,
  type StorageClient,
} from '@storage/api';
import { StripeStandIn } from '../../../packages/api/integration/stripe-stand-in';
import { signIn } from './auth';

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

/** A fresh household with one thing for sale at $45. */
async function thingForSale(title: string): Promise<string> {
  const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const staff = await as('staff@storage.test');
  const email = `shop-e2e-${Date.now()}@storage.test`;
  const { profile } = await createCustomer(staff, { email, full_name: 'Shay Seller' });
  await svc.auth.admin.updateUserById(profile.id, { password: 'password123' });
  const { data: locker } = await svc.from('locations').select('id').eq('name', 'Locker C').single();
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
  await sellItem(seller, itemId, { listPrice: 4500, floorPrice: 4000 });
  return itemId;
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

  test('a visitor buys a thing, it leaves the shop, they book a collection time', async ({
    page,
    browser,
  }) => {
    const title = `Camp chair ${Date.now().toString(36)}`;
    const itemId = await thingForSale(title);
    // Never leave this machine: Stripe's page is stubbed.
    await page.route('https://checkout.stripe.com/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<title>Stripe test checkout</title><h1>Pay</h1>',
      }),
    );

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Local finds from Nelson' })).toBeVisible();
    await page.getByRole('link', { name: new RegExp(title) }).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await expect(page).toHaveTitle(new RegExp(title));
    const jsonLd = JSON.parse(
      (await page.locator('script[type="application/ld+json"]').textContent()) ?? '{}',
    );
    expect(jsonLd).toMatchObject({
      '@type': 'Product',
      name: title,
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
    await page.getByRole('radio').first().check();
    await page.getByRole('button', { name: 'Book this time' }).click();
    await expect(page.getByText('Booked. See you then.')).toBeVisible();
    await expect(page.getByText(/^Booked: /)).toBeVisible();

    // Gone from the shop at once.
    await page.goto('/');
    await expect(page.getByRole('link', { name: new RegExp(title) })).toHaveCount(0);
    await page.goto(`/items/${itemId}`);
    await expect(page.getByRole('heading', { name: 'This one has sold' })).toBeVisible();

    // Staff see the order to collect.
    const context = await browser.newContext();
    const admin = await context.newPage();
    await signIn(admin, 'admin@storage.test', '/admin/orders');
    const row = admin.getByRole('row', { name: new RegExp(title) });
    await expect(row).toContainText('To collect');
    await expect(row).toContainText('Pat Buyer');
    await context.close();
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
