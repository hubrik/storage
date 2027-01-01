/// <reference types="node" />
// A space that belongs to the team: named, shared, seen by someone else, and partly kept private.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  acceptAgreement,
  addOwnPlace,
  addOwnThings,
  createStorageClient,
  getLegalDocument,
} from '@storage/api';
import { axe, openFromMenu, openPart, part, signInWithCode, smallTargets } from './helpers';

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
const heading = (page: Page, name: string) =>
  page.getByRole('heading', { name, exact: true }).filter({ visible: true });
const seen = (page: Page, text: string | RegExp) =>
  expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();

async function make(name: string) {
  const email = `${name.toLowerCase()}-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const { error } = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: `${name} Miller` },
  });
  expect(error).toBeNull();
  await svc.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);
  return { email, db };
}

test('a home is shared with the team, and one area in it stays private', async ({
  page,
  browser,
}) => {
  const [robin, sam] = [await make('Robin'), await make('Sam')];
  const [home, garage] = [randomUUID(), randomUUID()];
  await addOwnPlace(robin.db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnPlace(robin.db, { id: garage, kind: 'locker', name: 'Garage', parentId: home });
  await addOwnThings(robin.db, home, [{ id: randomUUID(), title: 'Kayak', size: 'large' }]);
  await addOwnThings(robin.db, garage, [{ id: randomUUID(), title: 'Ladder', size: 'large' }]);

  // The team gets a name.
  await signInWithCode(page, robin.email);
  await openFromMenu(page, 'Account');
  await button(page, 'Your team').click();
  await button(page, 'Give it a name').click();
  await page.getByLabel('Name of the team').fill('The Millers');
  await button(page, 'Save the name').click();
  await expect(button(page, 'Change the name')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // Home is given to it, with what is in it.
  await button(page, /^Shared spaces/).click();
  await button(page, /^Home/).click();
  await openPart(page, 'Who sees it');
  await button(page, 'The Millers').click();
  await seen(page, /It belongs to The Millers then/);
  expect(await axe(page)).toEqual([]);
  await button(page, 'Yes, share it').click();
  await seen(page, 'Home belongs to The Millers now, with everything of yours in it.');
  await expect(part(page, 'Who sees it', 'The Millers')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // The garage stays Robin's.
  await button(page, /^Garage/).click();
  await expect(heading(page, 'Garage')).toHaveCount(1);
  await openPart(page, 'Who sees it');
  await button(page, 'Only me').click();
  await button(page, 'Yes, only mine').click();
  await seen(page, 'Garage is only yours now, with everything in it.');

  // Sam is invited to the shared spaces, which is what is chosen to begin with.
  await page.goto('/team');
  await seen(page, 'Home');
  await button(page, 'Invite someone').click();
  await page.getByLabel('Their email').fill(sam.email);
  await page.getByRole('radio', { name: /^Manage/ }).click();
  await expect(page.getByRole('radio', { name: /^Shared spaces only/ })).toBeChecked();
  expect(await axe(page)).toEqual([]);
  await button(page, 'Send the invitation').click();
  await seen(page, 'Can manage what the team shares');

  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    viewport: { width: 390, height: 844 },
  });
  const other = await context.newPage();
  await signInWithCode(other, sam.email);
  await seen(other, 'Robin Miller invited you to The Millers');
  await button(other, 'Join The Millers').click();

  // It is theirs together, not Robin's.
  await expect(heading(other, 'Our stuff')).toBeVisible();
  await expect(button(other, /Kayak/).first()).toBeVisible();
  await expect(other.getByText('Ladder')).toHaveCount(0);
  await expect(other.getByText(/Robin/).filter({ visible: true })).toHaveCount(0);
  expect(await axe(other)).toEqual([]);
  expect(await smallTargets(other)).toEqual([]);

  // Sam adds to it, and cannot take it for themselves.
  await other.getByRole('tab', { name: 'Places' }).click();
  await expect(heading(other, 'Our places')).toBeVisible();
  await expect(button(other, /^Garage/)).toHaveCount(0);
  await button(other, /^Home/).click();
  // Who sees it can be read there, and not changed.
  await seen(other, 'Who sees it');
  await expect(button(other, /^Who sees it/)).toHaveCount(0);
  await button(other, /^Add .*a bin/).click();
  const bin = button(other, 'Bin');
  if (await bin.count()) await bin.click();
  await button(other, 'Add the bin').click();
  await seen(other, 'Bin 1 is added.');
  await expect(button(other, 'Change the name')).toBeVisible();

  // Robin sees what is new there, and has the garage apart from it.
  await page.goto('/places');
  await button(page, 'The Millers').click();
  await expect(heading(page, 'Our places')).toBeVisible();
  await expect(button(page, /^Garage/)).toHaveCount(0);
  await expect(button(page, /^Home/)).toContainText('1 bin · 1 thing');
  await button(page, 'Mine').click();
  await expect(heading(page, 'My places')).toBeVisible();
  await expect(button(page, /Garage/)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await context.close();
});
