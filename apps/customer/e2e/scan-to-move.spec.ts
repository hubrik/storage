/// <reference types="node" />
// Moving things by the label of the place they go to: one from its page, several from My stuff.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  acceptAgreement,
  addOwnPlace,
  addOwnThings,
  createStorageClient,
  getLegalDocument,
  labelOwn,
  listLabels,
  makeOwnLabels,
} from '@storage/api';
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

/** The screens under the open one stay in the page, hidden. */
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
const seen = (page: Page, text: string) =>
  expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();

/** There is no camera in this browser, so the code is typed. */
async function type(page: Page, code: string) {
  await page.getByLabel('Code on the label').filter({ visible: true }).fill(code);
  await button(page, 'Use this code').click();
}

test('a thing goes to the place whose label is scanned', async ({ page }) => {
  const email = `scan-move-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const { error } = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Mo Ver' },
  });
  expect(error).toBeNull();
  await svc.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);
  const [one, two, onShelf, onSkis, blank] = (
    await listLabels(db, { batchId: await makeOwnLabels(db, 5) })
  ).map((l) => l.code) as [string, string, string, string, string];
  const [home, den, shelf] = [randomUUID(), randomUUID(), randomUUID()];
  const [bin1, bin2] = [randomUUID(), randomUUID()];
  const [lamp, rope, skis] = [randomUUID(), randomUUID(), randomUUID()];
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnPlace(db, { id: den, kind: 'locker', name: 'Den', parentId: home });
  await addOwnPlace(db, { id: shelf, kind: 'shelf', name: 'Tall shelf', parentId: den });
  await labelOwn(db, onShelf, { kind: 'shelf', id: shelf });
  for (const [id, name, labelCode] of [
    [bin1, 'Bin 1', one],
    [bin2, 'Bin 2', two],
  ] as const)
    await addOwnPlace(db, { id, kind: 'bin', name, parentId: den, labelCode });
  await addOwnThings(db, bin1, [
    { id: lamp, title: 'Lamp', size: 'small' },
    { id: rope, title: 'Rope', size: 'small' },
  ]);
  await addOwnThings(db, home, [{ id: skis, title: 'Skis', size: 'oversized' }]);
  await labelOwn(db, onSkis, { kind: 'item', id: skis });
  const where = async () =>
    (await db.from('items').select('title, location:locations(name)').order('title')).data?.map(
      (i) => `${i.title} ${i.location?.name}`,
    );

  // One thing, on its page.
  await signInWithCode(page, email);
  await page.goto(`/item/${lamp}`);
  await button(page, 'Move it').click();
  await expect(button(page, /^Scan a label/)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, /^Scan a label/).click();
  await button(page, 'Type the code instead').click();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // What it cannot go to says why, and nothing moves.
  await type(page, 'ZZZZZZZZ');
  await seen(page, 'We do not know that label.');
  await type(page, one);
  await seen(page, 'That is Bin 1, where it is now.');
  await type(page, onSkis);
  await seen(page, 'That label is on a thing.');
  await type(page, blank);
  await seen(page, 'That label is not on anything yet.');
  expect(await where()).toEqual(['Lamp Bin 1', 'Rope Bin 1', 'Skis Home']);

  // The list is still there.
  await button(page, 'Pick from the list instead').click();
  await expect(button(page, /^Bin 2/)).toBeVisible();
  await button(page, /^Scan a label/).click();
  await button(page, 'Type the code instead').click();
  await type(page, two);
  await seen(page, 'It is in Bin 2 now.');
  expect(await where()).toEqual(['Lamp Bin 2', 'Rope Bin 1', 'Skis Home']);

  // Too big for a bin, but not for a shelf.
  await page.goto(`/item/${skis}`);
  await button(page, 'Move it').click();
  await button(page, /^Scan a label/).click();
  await button(page, 'Type the code instead').click();
  await type(page, two);
  await seen(page, 'That is Bin 2. This is marked as too big for a bin.');
  await type(page, onShelf);
  await seen(page, 'It is in Tall shelf now.');

  // Several at once.
  await page.goto('/');
  await button(page, 'Select things').click();
  await page.getByRole('checkbox', { name: /Lamp/ }).click();
  await page.getByRole('checkbox', { name: /Rope/ }).click();
  await button(page, 'Move').click();
  await button(page, /^Scan a label/).click();
  await button(page, 'Type the code instead').click();
  expect(await axe(page)).toEqual([]);
  await type(page, onShelf);
  await seen(page, '2 things are in Tall shelf now.');
  expect(await where()).toEqual(['Lamp Tall shelf', 'Rope Tall shelf', 'Skis Tall shelf']);
});
