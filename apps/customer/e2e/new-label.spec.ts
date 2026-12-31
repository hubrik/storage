/// <reference types="node" />
// A new label: on something new, or in place of the label of something there already.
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
const heading = (page: Page, name: string) =>
  page.getByRole('heading', { name, exact: true }).filter({ visible: true });
async function checks(page: Page) {
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
}

/** There is no camera in this browser, so the code is typed. */
async function scan(page: Page, code: string) {
  await page.goto('/places/scan');
  await expect(heading(page, 'Scan a label')).toBeVisible();
  await button(page, 'Type the code instead').click();
  await page.getByLabel('Code on the label').filter({ visible: true }).fill(code);
  await button(page, 'Use this code').click();
}

test('a new label goes on something new, or replaces one', async ({ page }) => {
  const email = `nora-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const { error } = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Nora Miller' },
  });
  expect(error).toBeNull();
  await svc.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);
  const codes = (await listLabels(db, { batchId: await makeOwnLabels(db, 7) })).map((l) => l.code);
  const [home, shelf, bin, skis] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const labels = async () =>
    Object.fromEntries(
      ((await db.rpc('own_places')).data ?? []).map((p) => [p.name, p.label] as const),
    );

  await signInWithCode(page, email);
  await expect(heading(page, 'My stuff')).toBeVisible();

  // Nothing here yet: the label starts the first place, with nothing to replace.
  await scan(page, codes[0]!);
  await expect(heading(page, 'A new label')).toBeVisible();
  await expect(button(page, 'Replace')).toBeDisabled();
  await checks(page);
  await button(page, 'New').click();
  await expect(button(page, /^(Bin|Locker|Area|Floor|Large thing) /)).toHaveCount(0);
  await button(page, /^Place /).click();
  await button(page, 'Cabin').click();
  await checks(page);
  await button(page, 'Add the place').click();
  await expect(heading(page, 'Cabin')).toBeVisible();
  expect((await labels()).Cabin).toBe(codes[0]);

  const cabin = (await db.rpc('own_places')).data!.find((p) => p.name === 'Cabin')!.id;
  await addOwnPlace(db, { id: home, kind: 'locker', name: 'Den', parentId: cabin });
  await addOwnPlace(db, { id: shelf, kind: 'shelf', name: 'Left shelf', parentId: home });
  await addOwnPlace(db, {
    id: bin,
    kind: 'bin',
    name: 'Bin 1',
    parentId: shelf,
    labelCode: codes[1],
  });
  await addOwnThings(db, home, [{ id: skis, title: 'Skis', size: 'oversized' }]);

  // Back goes one step back, and the label is still there.
  await scan(page, codes[2]!);
  await button(page, 'New').click();
  await expect(heading(page, 'What is new?')).toBeVisible();
  await checks(page);
  await button(page, /^Floor /).click();
  await expect(heading(page, 'Where is the new floor?')).toBeVisible();
  await button(page, 'Back').click();
  await button(page, 'Back').click();
  await expect(heading(page, 'A new label')).toBeVisible();
  await button(page, 'New').click();
  await button(page, /^Floor /).click();
  await button(page, /^Cabin/).click();
  await page.getByLabel('Name of the floor').fill('Upstairs');
  await button(page, 'Add the floor').click();
  await expect(heading(page, 'Upstairs')).toBeVisible();
  expect((await labels()).Upstairs).toBe(codes[2]);

  // A bin is named already.
  await scan(page, codes[3]!);
  await button(page, 'New').click();
  await button(page, /^Bin /).click();
  await checks(page);
  await button(page, /^Left shelf/).click();
  await expect(button(page, 'Scan its label')).toHaveCount(0);
  await button(page, 'Add the bin').click();
  await expect(heading(page, 'Bin 2')).toBeVisible();
  expect((await labels())['Bin 2']).toBe(codes[3]);

  // A large thing, which can stand in a room.
  await scan(page, codes[4]!);
  await button(page, 'New').click();
  await button(page, /^Large thing /).click();
  await button(page, /^Den/).click();
  await button(page, 'Add it').click();
  await expect(page.getByText('Give it a name.')).toBeVisible();
  await page.getByLabel('Name of the thing').fill('Ladder');
  await checks(page);
  await button(page, 'Add it').click();
  await expect(heading(page, 'Ladder')).toBeVisible();

  // One that has a label is asked about first. One that has none is not.
  await scan(page, codes[5]!);
  await button(page, 'Replace').click();
  await expect(heading(page, 'Has a label now')).toBeVisible();
  await expect(button(page, /^Ladder Has a label/)).toBeVisible();
  await checks(page);
  await button(page, /^Bin 1/).click();
  await expect(page.getByText('Replace the label on Bin 1?')).toBeVisible();
  await checks(page);
  await button(page, 'Keep the old one').click();
  expect((await labels())['Bin 1']).toBe(codes[1]);
  await button(page, /^Bin 1/).click();
  await button(page, 'Yes, replace it').click();
  await expect(heading(page, 'Bin 1')).toBeVisible();
  expect((await labels())['Bin 1']).toBe(codes[5]);

  await scan(page, codes[6]!);
  await button(page, 'Replace').click();
  await button(page, /^Left shelf/).click();
  await expect(heading(page, 'Left shelf')).toBeVisible();
  expect((await labels())['Left shelf']).toBe(codes[6]);
  // It is in use now.
  await expect(labelOwn(db, codes[6]!, { kind: 'item', id: skis })).rejects.toThrow();
});
