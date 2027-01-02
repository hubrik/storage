/// <reference types="node" />
// Someone sells a thing at home on their own account elsewhere: we help with the words, and keep track.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { addMyPhoto, addOwnPlace, addOwnThings, createStorageClient } from '@storage/api';
import { axe, closeThing, signInWithCode, smallTargets } from './helpers';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });

test.use({
  storageState: { cookies: [], origins: [] },
  permissions: ['clipboard-read', 'clipboard-write'],
});

/** The screens under the open one stay in the page, hidden. */
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
const seen = (page: Page, text: string | RegExp) =>
  expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();
const fine = async (page: Page) => {
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
};
const copied = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

test('a thing at home is posted on other sites, sold, and back again', async ({ page }) => {
  const email = `seller-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const { error } = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Sel Ler' },
  });
  expect(error).toBeNull();
  await svc.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  const [home, skis] = [randomUUID(), randomUUID()];
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnThings(db, home, [{ id: skis, title: 'Skis', size: 'large' }]);
  await svc
    .from('items')
    .update({
      brand: 'Rossignol',
      condition: 'good',
      condition_note: 'Scratch on the left one',
      list_price: 4500,
      floor_price: 3000,
    })
    .eq('id', skis);

  await signInWithCode(page, email);
  await button(page, /Skis/).click();
  await button(page, /^Put it up for sale/).click();
  await seen(page, 'On other sites');
  await fine(page);

  // eBay has a button of its own. The other sites share a page with the words, and a button for each.
  await expect(button(page, /^eBay/)).toBeVisible();
  await expect(button(page, /^Kijiji/)).toHaveCount(0);
  await button(page, /^Other marketplaces/).click();
  await seen(page, 'Rossignol Skis');
  await button(page, 'Copy the title').click();
  await expect(button(page, 'Copied the title')).toBeVisible();
  expect(await copied(page)).toBe('Rossignol Skis');
  await button(page, 'Copy the description').click();
  await expect(button(page, 'Copied the description')).toBeVisible();
  expect(await copied(page)).toBe(
    'Brand: Rossignol\nCondition: Good\nMarks and faults: Scratch on the left one',
  );
  await button(page, 'Copy the price').click();
  await expect(button(page, 'Copied the price')).toBeVisible();
  expect(await copied(page)).toBe('45');
  // The lowest price is nobody's business. The thing's own page, under this one, does have it.
  await expect(page.getByText('$30').filter({ visible: true })).toHaveCount(0);
  await fine(page);
  for (const site of ['Facebook Marketplace', 'Kijiji', 'Poshmark', 'Depop', 'Craigslist'])
    await expect(button(page, `Open ${site}`)).toBeVisible();
  await expect(button(page, 'Open eBay')).toHaveCount(0);
  await seen(page, 'It has no title, so paste the title above the description.');
  await button(page, 'I posted it on Kijiji').click();
  await seen(page, 'You posted it here');
  await expect(button(page, 'Open Kijiji')).toHaveCount(0);

  // One we do not know, without leaving the page.
  await expect(button(page, 'I posted it')).toBeDisabled();
  await page.getByLabel('Name of the site').filter({ visible: true }).fill('Ski swap');
  await button(page, 'I posted it').click();
  await seen(page, 'Posted on Ski swap');
  await fine(page);
  await button(page, 'Back').click();
  await expect(button(page, 'I took it off Kijiji')).toBeVisible();
  await expect(button(page, 'I took it off Ski swap')).toBeVisible();
  await fine(page);

  // It sold on one of them, and still has to come off the other.
  await button(page, 'It sold').click();
  await button(page, 'Kijiji').click();
  await page.getByLabel('What it sold for', { exact: true }).fill('40');
  await fine(page);
  await button(page, 'It sold').click();
  await seen(page, 'Sold for $40 on Kijiji.');
  await expect(button(page, 'I took it off Kijiji')).toHaveCount(0);
  await expect(button(page, 'I took it off Ski swap')).toBeVisible();
  await fine(page);
  await button(page, 'Back').click();

  // On its page and in the list. Nothing about a selling fee: it was not our sale.
  await seen(page, /Still on Ski swap/);
  await expect(page.getByText(/selling fee/)).toHaveCount(0);
  await expect(button(page, 'Move it')).toHaveCount(0);
  await fine(page);
  await closeThing(page);
  await seen(page, 'Sold for $40 on Kijiji · still on Ski swap');
  await button(page, /Skis/).click();
  await button(page, /^Sold for \$40/).click();
  await button(page, 'I took it off Ski swap').click();
  await seen(page, 'It is off Ski swap.');

  // The buyer never came.
  await button(page, 'It did not sell after all').click();
  await seen(page, 'It is back on your list, where it was.');
  await button(page, 'Back').click();
  await expect(button(page, 'Move it')).toBeVisible();
  const { data } = await db.from('items').select('status, location_id').eq('id', skis).single();
  expect(data).toEqual({ status: 'stored', location_id: home });
});

test('a thing at home goes in our shop, sells, and is on its way to the buyer', async ({
  page,
}) => {
  page.setDefaultTimeout(20_000);
  const email = `homeshop-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Hom Er' },
  });
  expect(made.error).toBeNull();
  await svc.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  const [home, skis] = [randomUUID(), randomUUID()];
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnThings(db, home, [{ id: skis, title: 'Skis', size: 'large' }]);
  await addMyPhoto(db, skis, randomUUID(), new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer);

  await signInWithCode(page, email);
  await button(page, /^(?!Look).*Skis/).click();
  await button(page, /^Put it up for sale/).click();
  // Our shop is the first choice, above the other sites.
  const first = await button(page, /^Sell it in our shop/).boundingBox();
  const other = await button(page, /^eBay/).boundingBox();
  expect(first!.y).toBeLessThan(other!.y);
  await fine(page);
  await button(page, /^Sell it in our shop/).click();
  const field = (name: string) => page.getByLabel(name, { exact: true }).filter({ visible: true });
  await field('What buyers should know').fill('Waxed last winter.');
  await button(page, 'Put it in the shop').click();
  await seen(page, 'Choose what kind of thing it is.');
  await button(page, 'Camping, water and sports').click();
  await button(page, 'Good').click();
  await field('Your price').fill('45');
  await field('What shipping costs the buyer').fill('12');
  await seen(page, 'The buyer pays $57. You get $52.50, after our fee of $4.50.');
  await fine(page);
  await button(page, 'Put it in the shop').click();
  await expect(button(page, /^For sale for \$45/)).toBeVisible();
  await fine(page);

  // Anyone sees it in the shop. Then a buyer pays.
  await button(page, 'Back').click();
  await seen(page, 'In our shop for $45, $12 shipping');
  const { error } = await svc.rpc('record_home_payment', {
    p_item_id: skis,
    p_session_id: `cs_test_${randomUUID()}`,
    p_payment_intent_id: `pi_${randomUUID()}`,
    p_amount: 5700,
    p_shipping: 1200,
    p_buyer_token: randomUUID(),
    p_buyer_name: 'Pat Buyer',
    p_buyer_email: 'pat@buyer.test',
    p_buyer_phone: '',
    p_ship_to: {
      name: 'Pat Buyer',
      line1: '1 Vernon Street',
      line2: null,
      city: 'Nelson',
      province: 'BC',
      postal_code: 'V1L 4E1',
    },
  });
  expect(error).toBeNull();
  await closeThing(page);
  await button(page, /^(?!Look).*Skis/).click();
  await button(page, /^Sold\. Send it to the buyer/).click();
  await seen(page, /Nelson BC V1L 4E1/);
  await button(page, 'Copy the address').click();
  expect(await copied(page)).toContain('1 Vernon Street');
  await fine(page);
  await button(page, 'I cannot send it').click();
  await expect(button(page, 'Give the money back')).toBeDisabled();
  await fine(page);
  await button(page, 'Do not cancel').click();
  await field('Tracking number, if there is one').fill('CP123');
  await button(page, 'I sent it').click();
  await seen(page, 'On its way to the buyer');
  await fine(page);
});
