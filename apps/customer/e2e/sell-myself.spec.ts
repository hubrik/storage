/// <reference types="node" />
// Someone sells a thing at home on their own account elsewhere: we help with the words, and keep track.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { addOwnPlace, addOwnThings, createStorageClient } from '@storage/api';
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
  await button(page, /^Post it for sale/).click();
  await seen(page, 'Where do you want to post it?');
  await fine(page);

  // The words for a site, and that it is posted there.
  await button(page, /^Kijiji/).click();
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
  // The lowest price is nobody's business.
  await expect(page.getByText('$30')).toHaveCount(0);
  await fine(page);
  await button(page, 'I posted it').click();
  await expect(button(page, 'I took it off Kijiji')).toBeVisible();

  // One without a title, and one we do not know.
  await button(page, /^Depop/).click();
  await seen(page, /Depop has no title/);
  await expect(button(page, 'Copy the title')).toHaveCount(0);
  await button(page, 'Back').click();
  await button(page, /^Somewhere else/).click();
  await expect(button(page, 'I posted it')).toBeDisabled();
  await page.getByLabel('Name of the site').filter({ visible: true }).fill('Ski swap');
  await button(page, 'I posted it').click();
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
