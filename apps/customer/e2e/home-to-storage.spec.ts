/// <reference types="node" />
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  acceptAgreement,
  addOwnPlace,
  addOwnThings,
  createStorageClient,
  getLegalDocument,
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
const heading = (page: Page, name: string) =>
  page.getByRole('heading', { name, exact: true }).filter({ visible: true });
const text = (page: Page, words: string | RegExp) =>
  page.getByText(words).filter({ visible: true });

/** Two things in a bin in a garage, signed in and on the page of the bin. */
async function binAtHome(page: Page) {
  const email = `robin-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Robin Garage' },
  });
  expect(made.error).toBeNull();
  await svc.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);
  const [label] = await listLabels(db, { batchId: await makeOwnLabels(db, 1) });
  const [place, room, bin] = [randomUUID(), randomUUID(), randomUUID()];
  await addOwnPlace(db, { id: place, kind: 'site', name: 'Garage', parentId: null });
  await addOwnPlace(db, { id: room, kind: 'locker', name: 'Back room', parentId: place });
  await addOwnPlace(db, {
    id: bin,
    kind: 'bin',
    name: 'Bin 1',
    parentId: room,
    labelCode: label?.code,
  });
  await addOwnThings(db, bin, [
    { id: randomUUID(), title: 'Skis', size: 'medium' },
    { id: randomUUID(), title: 'Camp stove', size: 'small' },
  ]);

  await signInWithCode(page, email);
  await page.goto(`/places/${bin}`);
  await expect(heading(page, 'Bin 1')).toBeVisible({ timeout: 20_000 });
}

test('what is in a bin at home goes on the pickup list, and is booked', async ({ page }) => {
  await binAtHome(page);

  // Everything about the bin itself is behind the icon at the top right.
  const settings = button(page, 'Settings of Bin 1');
  const at = await settings.boundingBox();
  expect(at?.x ?? 0).toBeGreaterThan(300);
  expect(at?.y ?? 999).toBeLessThan(60);
  await expect(settings).toHaveAttribute('aria-expanded', 'false');
  await settings.click();
  const close = button(page, 'Close the settings');
  await expect(close).toHaveAttribute('aria-expanded', 'true');
  await expect(button(page, 'Remove it')).toBeVisible();
  await expect(button(page, 'Add things')).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await close.click();
  await expect(button(page, 'Remove it')).toHaveCount(0);

  await settings.click();
  await button(page, 'Move it').click();
  await expect(button(page, /^To our storage/)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await button(page, /^To our storage/).click();
  await expect(text(page, '2 things from Bin 1 are on your pickup list.')).toBeVisible();
  await expect(text(page, /^On your pickup list$/)).toHaveCount(2);
  expect(await axe(page)).toEqual([]);

  // Off again for one of them, on its own page, and back on.
  await button(page, /^Skis/).click();
  await expect(heading(page, 'Skis')).toBeVisible();
  await button(page, 'Move it').click();
  await button(page, 'Take off the pickup list').click();
  await expect(text(page, 'It is off your pickup list.')).toBeVisible();
  await button(page, 'Back').click();
  await button(page, 'Move it').click();
  await button(page, /^To our storage/).click();
  await expect(text(page, 'It is on your pickup list.')).toBeVisible();

  await button(page, /^Go to your pickup/).click();
  await expect(heading(page, 'Book a pickup')).toBeVisible();
  await expect(text(page, /From your places at home/)).toBeVisible();
  await expect(button(page, 'Remove Skis')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  // The stove stays at home after all.
  await button(page, 'Remove Camp stove').click();
  await page.getByLabel('Street address').fill('12 Baker St, Nelson');
  await page.getByRole('radio').filter({ visible: true }).first().click();
  await button(page, 'Book pickup of 1 thing').click();
  await expect(heading(page, 'Your pickup')).toBeVisible();
  await expect(text(page, 'Skis').first()).toBeVisible();

  // At home, only the stove is left. Cancelling brings the skis back, still on the list.
  await page.goto('/places');
  // The first page lists the areas too, so there is no stop at the garage.
  await button(page, /^Back room/).click();
  await button(page, /^Bin 1/).click();
  await expect(text(page, 'In it (1)')).toBeVisible();
  await expect(text(page, /1 thing from here is booked for a pickup/)).toBeVisible();
  await page.goto('/book-pickup');
  await button(page, 'Cancel this pickup').click();
  await button(page, 'Yes, cancel it').click();
  await expect(heading(page, 'Book a pickup')).toBeVisible();
  await expect(button(page, 'Remove Skis')).toBeVisible();
  await expect(button(page, 'Remove Camp stove')).toHaveCount(0);
});
