/// <reference types="node" />
// Someone sells a thing at home on their own eBay account, from the app. eBay is a stand-in. Its page to
// sign in on is not opened here: it comes back to the app only on a phone.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  addMyPhoto,
  addOwnPlace,
  addOwnThings,
  connectOwnEbay,
  createStorageClient,
  finishOwnEbay,
} from '@storage/api';
import { EbayStandIn } from '../../../packages/api/integration/ebay-stand-in';
import { axe, signInWithCode, smallTargets } from './helpers';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });

test.use({ storageState: { cookies: [], origins: [] } });
const ebay = new EbayStandIn();
test.beforeAll(() => ebay.start());
test.afterAll(() => ebay.stop());

/** The screens under the open one stay in the page, hidden. */
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
const field = (page: Page, name: string) =>
  page.getByLabel(name, { exact: true }).filter({ visible: true });
const seen = (page: Page, text: string | RegExp) =>
  expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();
const fine = async (page: Page) => {
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
};
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test('a thing at home is sold on their own eBay', async ({ page }) => {
  const email = `appebay-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Abe Bay' },
  });
  expect(made.error).toBeNull();
  await svc
    .from('profiles')
    .update({ onboarded_at: new Date().toISOString(), home_unlimited: true })
    .eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  const [home, lamp] = [randomUUID(), randomUUID()];
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnThings(db, home, [{ id: lamp, title: 'Desk lamp', size: 'small' }]);
  await addMyPhoto(db, lamp, randomUUID(), new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer);

  await signInWithCode(page, email);
  // A tap in the moment that the list is first drawn can get lost, so tap again until it opens.
  const sell = button(page, 'Sell it');
  await expect(async () => {
    if (!(await sell.isVisible())) await button(page, /Desk lamp Home/).click({ timeout: 5_000 });
    await expect(sell).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 40_000 });
  await sell.click();
  await button(page, /^Put it up for sale/).click();
  await button(page, /^eBay/).click();
  await expect(button(page, 'Connect my eBay account')).toBeVisible();
  await seen(page, 'Or post it on eBay yourself');
  await fine(page);
  await shot(page, 'app-connect');

  const state = new URL(await connectOwnEbay(db, 'app')).searchParams.get('state')!;
  await finishOwnEbay(db, { code: 'code', state });
  await button(page, 'Back').click();
  await button(page, /^eBay/).click();
  await seen(page, /Connected as stand_in_seller/);
  await expect(button(page, 'Next')).toBeDisabled();
  await field(page, 'Price').fill('45');
  await field(page, 'Your postal code').fill('V1L 4J5');
  await fine(page);
  await shot(page, 'app-words');
  await button(page, 'Next').click();
  await seen(page, 'Category on eBay');
  await expect(button(page, 'Put it on eBay')).toBeDisabled();
  await field(page, 'Brand').fill('IKEA');
  await button(page, 'Desk Lamp').click();
  await fine(page);
  await shot(page, 'app-asks');
  await button(page, 'Put it on eBay').click();
  await seen(page, '$45, plus $15 for mailing, or pickup');
  await expect(button(page, 'I took it off eBay')).toHaveCount(0);
  await fine(page);
  await shot(page, 'app-live');

  await button(page, 'Change it').click();
  await expect(field(page, 'Price')).toHaveValue('45');
  await button(page, 'Back').click();
  await button(page, 'Take it off eBay').click();
  await seen(page, 'It is off eBay.');
  await expect(button(page, 'See it on eBay')).toHaveCount(0);
});
