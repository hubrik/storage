// Offering space at home to store other people's things, from the app.
/// <reference types="node" />
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { acceptAgreement, addOwnPlace, createStorageClient, getLegalDocument } from '@storage/api';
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

test('who is invited applies to be a host, changes it and withdraws', async ({ page }) => {
  const email = `hugo-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Hugo Host' },
  });
  expect(made.error).toBeNull();
  await svc
    .from('profiles')
    .update({ onboarded_at: new Date().toISOString(), host_invited: true })
    .eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);
  const home = randomUUID();
  const garage = randomUUID();
  await addOwnPlace(db, { id: home, kind: 'site', name: 'House', parentId: null });
  await addOwnPlace(db, { id: garage, kind: 'locker', name: 'Garage', parentId: home });
  await addOwnPlace(db, { id: randomUUID(), kind: 'shelf', name: 'Workbench', parentId: garage });

  await signInWithCode(page, email);
  await page.getByRole('tab', { name: 'Places' }).click();
  await page.getByRole('button', { name: /^Become a host/ }).click();
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true }).filter({ visible: true });
  await expect(button('Send my application')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // Says what is missing.
  await button('Send my application').click();
  await expect(page.getByText('Choose the space you offer.')).toBeVisible();
  await page.getByLabel('Find a place').fill('bench');
  await expect(page.getByRole('button', { name: /^Workbench/ })).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/app-host-pick.png` });
  await page.getByLabel('Find a place').fill('attic');
  await expect(page.getByText('No place found.')).toBeVisible();
  await page.getByLabel('Clear the search').click();
  await page.getByRole('button', { name: /^Garage/ }).click();
  await expect(
    page.getByRole('button', { name: /^Garage.*In House.*choose another/ }),
  ).toBeVisible();
  await page.getByLabel('Address').fill('5 Test Street, Nelson');
  await page.getByLabel(/^About the space/).fill('Dry, with a lock on the door.');
  await page.getByLabel('When people can come').fill('Saturdays 9 to 12');
  await page.getByLabel('A bin, each month', { exact: true }).fill('17');
  await button('Send my application').click();
  await expect(page.getByText('We are checking your application')).toBeVisible();
  await expect(page.getByText('Criminal record check')).toBeVisible();
  expect(await axe(page)).toEqual([]);

  await page.getByLabel('How many bins fit? At most 10.').fill('11');
  await button('Save').click();
  await expect(page.getByText('A host can take 1 to 10 bins')).toBeVisible();
  await page.getByLabel('How many bins fit? At most 10.').fill('4');
  await button('Save').click();
  await expect(page.getByText('Saved.')).toBeVisible();
  const { data } = await svc.from('host_applications').select('bins_max, bin_price_cents, address');
  expect(data).toContainEqual({
    bins_max: 4,
    bin_price_cents: 1700,
    address: '5 Test Street, Nelson',
  });

  // The week they are open, and someone who helps.
  await page.getByLabel('Saturday, from').fill('9');
  await button('Save the times').click();
  await expect(page.getByText('Saturday: give both times, like 9 am and 5 pm.')).toBeVisible();
  await page.getByLabel('Saturday, until').fill('noon');
  await button('Save the times').click();
  await expect(page.getByText('Saturday: give both times, like 9 am and 5 pm.')).toBeVisible();
  await page.getByLabel('Saturday, until').fill('12 pm');
  await button('Save the times').click();
  await expect(page.getByLabel('Saturday, until')).toHaveValue('12 pm');
  await expect(page.getByText('Times saved.')).toBeVisible();
  await page.getByLabel('Their name').fill('Hal');
  await page.getByLabel('Their email').fill('hal@storage.test');
  await button('Add a helper').click();
  await expect(page.getByText('We still have to check them.')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button('Remove Hal').click();
  await button('Yes, remove').click();
  await expect(page.getByText('hal@storage.test')).toHaveCount(0);

  await button('Withdraw my application').click();
  await button('Yes, withdraw it').click();
  await expect(page.getByText('You took your application back.')).toBeVisible();
});
