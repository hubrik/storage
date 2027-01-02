// Someone sells a thing at home in our shop, a visitor buys it, and the seller sends it to them.
import { execSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { addMyPhoto, addOwnPlace, addOwnThings, createStorageClient } from '@storage/api';
import { signIn } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });

/** What Stripe sends when the buyer has paid. Local only: the secret matches supabase/config.jsonc. */
async function paid(itemId: string, token: string, amount: number, shipping: number) {
  const id = `cs_test_${randomUUID()}`;
  const payload = JSON.stringify({
    id: `evt_${randomUUID()}`,
    object: 'event',
    api_version: '2026-11-18.endive',
    created: 0,
    type: 'checkout.session.completed',
    data: {
      object: {
        id,
        object: 'checkout.session',
        mode: 'payment',
        payment_status: 'paid',
        amount_total: amount,
        payment_intent: `pi_${id}`,
        metadata: {
          kind: 'from_home',
          item_id: itemId,
          buyer_token: token,
          shipping_cents: String(shipping),
        },
        customer_details: { name: 'Pat Buyer', email: 'pat@buyer.test', phone: null },
        collected_information: {
          shipping_details: {
            name: 'Pat Buyer',
            address: {
              line1: '1 Vernon Street',
              line2: null,
              city: 'Nelson',
              state: 'BC',
              postal_code: 'V1L 4E1',
              country: 'CA',
            },
          },
        },
      },
    },
  });
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', 'whsec_local_stand_in').update(`${t}.${payload}`).digest('hex');
  const res = await fetch(`${status.API_URL}/functions/v1/stripe-webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': `t=${t},v1=${v1}` },
    body: payload,
  });
  expect(res.status).toBe(200);
}

test('a thing at home is sold in our shop and sent to its buyer', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const stamp = Date.now().toString(36);
  const email = `fromhome-${stamp}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Homer Seller' },
  });
  expect(made.error).toBeNull();
  await svc.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  const [home, skis] = [randomUUID(), randomUUID()];
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnThings(db, home, [{ id: skis, title: `Skis ${stamp}`, size: 'large' }]);
  await addMyPhoto(db, skis, randomUUID(), new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer);

  await signIn(page, email, `/stuff/${skis}`);
  const part = page.getByRole('region', { name: 'Sell it yourself' });
  await expect(part).toBeVisible({ timeout: 20_000 });
  const shop = page.getByRole('region', { name: 'STOR.IST shop' });
  const fine = async (p = page) =>
    expect(
      (await new AxeBuilder({ page: p }).include('main').analyze()).violations.map((v) => v.id),
    ).toEqual([]);

  // Our shop is the first choice, above the other sites.
  const [ours, kijiji] = await Promise.all([
    shop.getByRole('button', { name: 'Sell it in our shop' }).boundingBox(),
    part.getByRole('button', { name: 'Other marketplaces', exact: true }).boundingBox(),
  ]);
  expect(ours!.y).toBeLessThan(kijiji!.y);
  await shop.getByRole('button', { name: 'Sell it in our shop' }).click();
  await shop.getByLabel('What buyers should know').fill('Waxed last winter.');
  await shop.getByLabel('Kind of thing').selectOption('outdoors');
  await shop.getByLabel('Its condition').selectOption('good');
  await shop.getByLabel('Your price').fill('45');
  await shop.getByLabel('What shipping costs the buyer').fill('12');
  await expect(
    shop.getByText('The buyer pays $57. You get $52.50, after our fee of $4.50.'),
  ).toBeVisible();
  await fine();
  await shop.getByRole('button', { name: 'Put it in the shop' }).click();
  await expect(shop.getByText(/^For sale for \$45, \$12 shipping/)).toBeVisible();
  await fine();

  // In the shop it says that it is theirs, and they cannot buy it.
  await page.goto(`/search?q=${stamp}`);
  await expect(page.getByRole('link', { name: /Skis/ })).toContainText('Yours');
  await fine();
  await page.goto(`/items/${skis}`);
  await expect(page.getByText(/^This is yours, so you cannot buy it/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Buy for/ })).toHaveCount(0);
  await fine();
  await page.getByRole('link', { name: 'Open it in My stuff' }).click();
  await expect(shop.getByText(/^For sale for \$45, \$12 shipping/)).toBeVisible();

  // A visitor sees who sends it and what it costs in all.
  const context = await browser.newContext();
  const visitor = await context.newPage();
  await visitor.setViewportSize({ width: 1150, height: 700 });
  await visitor.goto(`/items/${skis}`);
  await expect(visitor.getByText('plus $12 shipping')).toBeVisible();
  await expect(visitor.getByRole('button', { name: /\$57/ })).toBeVisible();
  await expect(visitor.getByText('Sold and sent by its owner')).toBeVisible();
  // Also while its photo is not there yet, the facts end above what is under them.
  const [facts, about] = await Promise.all([
    visitor.getByText('You cannot return it because you changed your mind.').boundingBox(),
    visitor.getByRole('heading', { name: 'About it' }).boundingBox(),
  ]);
  expect(facts!.y + facts!.height).toBeLessThan(about!.y);
  await expect(visitor.getByRole('button', { name: 'Send question' })).toHaveCount(0);
  await fine(visitor);
  const token = randomUUID();
  await paid(skis, token, 5700, 1200);
  await visitor.goto(`/orders/${token}`);
  await expect(visitor.getByRole('heading', { name: 'Its owner sends it to you' })).toBeVisible();
  await expect(visitor.getByRole('button', { name: /arrived/ })).toHaveCount(0);
  await fine(visitor);

  // The seller reads where it goes, and sends it.
  await page.reload();
  await expect(shop.getByText('Sold. Send it to the buyer')).toBeVisible();
  await expect(shop.getByText('Nelson BC V1L 4E1')).toBeVisible();
  await expect(part.getByRole('button', { name: 'Other marketplaces', exact: true })).toHaveCount(
    0,
  );
  await shop.getByLabel('Who carries it').fill('Canada Post');
  await shop.getByLabel('Tracking number, if there is one').fill('CP123');
  await fine();
  await shop.getByRole('button', { name: 'I sent it' }).click();
  await expect(shop.getByText('On its way to the buyer')).toBeVisible();

  // The buyer finds something wrong, the back office sees it, and then it is fine after all.
  await visitor.reload();
  await expect(visitor.getByText('CP123')).toBeVisible();
  await visitor.getByRole('button', { name: 'Something is wrong' }).click();
  await visitor.getByLabel('What is wrong? The seller reads this.').fill('One pole is missing.');
  await visitor.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(visitor.getByText('You told us that something is wrong')).toBeVisible();
  await fine(visitor);
  const office = await (await browser.newContext()).newPage();
  await signIn(office, 'admin@storage.test', '/admin/orders');
  const row = office.getByRole('row', { name: new RegExp(`Skis ${stamp}`) });
  await expect(row.getByText('Problem', { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(row.getByText(/One pole is missing/)).toBeVisible();
  await expect(row.getByRole('button', { name: /^Pay the seller/ })).toBeVisible();
  await fine(office);
  await office.context().close();

  await visitor.getByRole('button', { name: 'It arrived and it is fine' }).click();
  await expect(visitor.getByRole('heading', { name: 'It has arrived' })).toBeVisible();
  await fine(visitor);
  await context.close();
  await page.reload();
  await expect(shop.getByText('It has arrived')).toBeVisible();
  await expect(shop.getByText(/^\$52\.50 is yours/)).toBeVisible();
  await fine();
  const { data } = await svc
    .from('ledger_entries')
    .select('amount')
    .eq('customer_id', made.data.user!.id);
  expect(data!.reduce((sum, e) => sum + e.amount, 0)).toBe(-5250);
});
