/// <reference types="node" />
// Tags say what someone means to do with their things: on one, on several, and in the filters.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { addOwnPlace, addOwnThings, createStorageClient } from '@storage/api';
import { axe, closeThing, openPart, signInWithCode, smallTargets } from './helpers';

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
const seen = (page: Page, text: string | RegExp) =>
  expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();

test('things are tagged, one and several, and found by their tags', async ({ page }) => {
  const email = `tag-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const { error } = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Tag Ger' },
  });
  expect(error).toBeNull();
  await svc.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  const home = randomUUID();
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnThings(
    db,
    home,
    ['Lamp', 'Rope', 'Skis'].map((title) => ({ id: randomUUID(), title, size: 'small' as const })),
  );
  const tags = async () =>
    (await db.from('items').select('title, tags').order('title')).data?.map(
      (i) => `${i.title}: ${i.tags.join(' ')}`,
    );

  // One thing, on its own page.
  await signInWithCode(page, email);
  await button(page, /Lamp/).click();
  await openPart(page, 'Tags');
  await button(page, 'Repair').click();
  await button(page, 'Sell').click();
  await expect(button(page, 'Sell')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(tags).toEqual(['Lamp: sell repair', 'Rope: ', 'Skis: ']);
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await closeThing(page);
  await seen(page, 'Sell, Repair');

  // Several at once. What only some have says how many.
  await button(page, 'Select things').click();
  await expect(button(page, 'Tag')).toBeDisabled();
  await button(page, 'Select all 3').click();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, 'Tag').click();
  await seen(page, 'Tag 3 things');
  await expect(button(page, 'Sell (1)')).toHaveAttribute('aria-pressed', 'false');
  await button(page, 'Sell (1)').click();
  await expect(button(page, 'Sell')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Garbage').click();
  await button(page, 'Garbage').click();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, 'Save').click();
  await seen(page, 'The tags of 3 things are saved.');
  expect(await tags()).toEqual(['Lamp: sell repair', 'Rope: sell', 'Skis: sell']);

  // The filters.
  await button(page, 'Filter my stuff').click();
  await expect(button(page, /^Donate/)).toHaveCount(0);
  await button(page, 'Repair (1)').click();
  await button(page, 'Show 1 thing').click();
  await seen(page, '1 of 3 things');
  await expect(button(page, /Rope/)).toHaveCount(0);
  await button(page, 'Remove filter: Repair').click();
  await expect(button(page, /Rope/).first()).toBeVisible();
});
