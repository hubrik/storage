/// <reference types="node" />
// Several things chosen on My stuff: to another place at home, to our storage, and with no team yet.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  acceptAgreement,
  addOwnPlace,
  addOwnThings,
  createStorageClient,
  getLegalDocument,
  nameTeam,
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
const box = (page: Page, name: RegExp) => page.getByRole('checkbox', { name });
const seen = (page: Page, text: string | RegExp) =>
  expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();

test('several things are moved, sent to storage and given to the team at once', async ({
  page,
}) => {
  const email = `sel-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const { error } = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Sel Ect' },
  });
  expect(error).toBeNull();
  await svc.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);
  const [home, garage] = [randomUUID(), randomUUID()];
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnPlace(db, { id: garage, kind: 'locker', name: 'Garage', parentId: home });
  await addOwnThings(
    db,
    home,
    ['Lamp', 'Rope', 'Skis', 'Tent'].map((title) => ({
      id: randomUUID(),
      title,
      size: 'small' as const,
    })),
  );
  const where = async () =>
    (
      await db
        .from('items')
        .select('title, shared, to_storage_at, location:locations(name)')
        .order('title')
    ).data?.map(
      (i) =>
        `${i.title} ${i.location?.name}${i.to_storage_at ? ' listed' : ''}${i.shared ? ' team' : ''}`,
    );

  await signInWithCode(page, email);
  await button(page, 'Select things').click();
  for (const name of ['Delete', 'Move', 'Change ownership'])
    await expect(button(page, name)).toBeDisabled();
  expect(await axe(page)).toEqual([]);
  await box(page, /Lamp/).click();
  await box(page, /Skis/).click();
  await seen(page, '2 selected');
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // The buttons are where the tab bar was, over the list, until it is done.
  const tabs = page.getByRole('tablist');
  const at = await button(page, 'Move').boundingBox();
  expect(at!.y + at!.height).toBeGreaterThan(844 - 40);
  await expect(tabs).toHaveCount(0);

  // To another place at home.
  await button(page, 'Move').click();
  await seen(page, 'Move 2 things');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(button(page, /^Garage/)).toBeVisible();
  // They are at Home already.
  await expect(button(page, /^Home/)).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, /^Garage/).click();
  await seen(page, '2 things are in Garage now.');
  await expect(tabs).toBeVisible();
  expect(await where()).toEqual(['Lamp Garage', 'Rope Home', 'Skis Garage', 'Tent Home']);

  // To our storage.
  await button(page, 'Select things').click();
  await box(page, /Rope/).click();
  await box(page, /Tent/).click();
  await button(page, 'Move').click();
  await button(page, /^To our storage/).click();
  await seen(page, '2 things are on your pickup list.');
  await expect(button(page, /^Go to your pickup/)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await where()).toEqual([
    'Lamp Garage',
    'Rope Home listed',
    'Skis Garage',
    'Tent Home listed',
  ]);

  // And off the list again.
  await button(page, 'Select things').click();
  await box(page, /Rope/).click();
  await button(page, 'Move').click();
  await button(page, 'Take off the pickup list').click();
  await seen(page, 'Rope is off your pickup list.');

  // With nobody to give them to, it says what to do first.
  await button(page, 'Select things').click();
  await button(page, 'Select all 4').click();
  await button(page, 'Change ownership').click();
  await seen(page, 'There is nobody to give them to yet.');
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await button(page, 'Close').click();
  await nameTeam(db, 'The Ects');
  await button(page, 'Change ownership').click();
  await button(page, 'The Ects').click();
  await seen(page, 'Give 4 things to The Ects?');
  await button(page, 'Yes, give them').click();
  await seen(page, '4 things belong to The Ects now.');
  expect((await where())?.every((w) => w.endsWith(' team'))).toBe(true);
});
