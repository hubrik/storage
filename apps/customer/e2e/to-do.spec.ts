/// <reference types="node" />
// One list of what is left to do at home: labels for places, and loose things to put away.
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

const thing = (page: Page, name: string) =>
  page.getByRole('checkbox', { name, exact: true }).filter({ visible: true });

test('places get their labels, and loose things are put away together', async ({ page }) => {
  const { email, db } = await make('Toni');
  const [home, closet, shelf, bin1, bin2] = Array.from({ length: 5 }, () => randomUUID());
  const codes = (await listLabels(db, { batchId: await makeOwnLabels(db, 4) })).map((l) => l.code);
  await addOwnPlace(db, { id: home!, kind: 'site', name: 'Home', parentId: null });
  await addOwnPlace(db, { id: closet!, kind: 'locker', name: 'Closet', parentId: home! });
  await addOwnPlace(db, { id: shelf!, kind: 'shelf', name: 'Shelf 1', parentId: closet! });
  await addOwnPlace(db, {
    id: bin1!,
    kind: 'bin',
    name: 'Bin 1',
    parentId: closet!,
    labelCode: codes[0],
  });
  await addOwnPlace(db, { id: bin2!, kind: 'bin', name: 'Bin 2', parentId: closet! });
  const small = (title: string) => ({ id: randomUUID(), title, size: 'small' as const });
  await addOwnThings(db, closet!, ['Sketch book', 'Binder', 'Folders'].map(small));
  await addOwnThings(db, home!, [
    { id: randomUUID(), title: 'Ski bag', size: 'oversized' },
    small('Phone case'),
  ]);
  // Put away already: on a shelf, and in a bin.
  await addOwnThings(db, shelf!, [small('Lamp')]);
  await addOwnThings(db, bin1!, [small('Kettle')]);

  await signInWithCode(page, email);
  await page.getByRole('tab', { name: 'Places' }).click();
  // One label to add, and five things to put in a place.
  await expect(button(page, /^To do ?6$/)).toContainText('6');
  await expect(button(page, 'Scan a label')).toHaveCount(0);
  await expect(button(page, 'Labels')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, 'Scan').click();
  await expect(heading(page, 'Scan a label')).toBeVisible();
  await button(page, 'Back').click();
  await button(page, /^To do ?6$/).click();
  await expect(heading(page, 'Add labels to places (1)')).toBeVisible();
  await expect(heading(page, 'Put things in places (5)')).toBeVisible();
  await expect(page.getByRole('checkbox').filter({ visible: true })).toHaveCount(5);
  await expect(thing(page, 'Lamp')).toHaveCount(0);
  await expect(thing(page, 'Kettle')).toHaveCount(0);

  // The three in the closet go in a bin together. The one without a label is not offered.
  await button(page, 'Choose all 3, Closet, Home').click();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, 'Choose where these 3 go').click();
  await expect(heading(page, 'Where do these 3 go?')).toBeVisible();
  await expect(button(page, /^Bin 2/)).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, /^Bin 1/).click();
  await expect(page.getByText('3 things are in Bin 1 now.')).toBeVisible();
  await expect(heading(page, 'Put things in places (2)')).toBeVisible();

  // A new bin for the next one, made on the way.
  await thing(page, 'Phone case').click();
  await button(page, 'Choose where it goes').click();
  await button(page, 'A new bin in Home').click();
  await button(page, 'Scan its label').click();
  await button(page, 'Type the code instead').click();
  await page.getByLabel('Code on the label').fill(codes[1]!);
  await button(page, 'Use this code').click();
  await expect(page.getByText('Bin 3 is added. Tap it to put it in.')).toBeVisible();
  await button(page, /^Bin 3/).click();
  await expect(page.getByText('Phone case is in Bin 3 now.')).toBeVisible();

  // Too big for a bin: only the shelf. It stays where it is, with a label of its own.
  await thing(page, 'Ski bag').click();
  await button(page, 'Choose where it goes').click();
  await expect(button(page, /^Shelf 1/)).toBeVisible();
  await expect(button(page, /^Bin 1/)).toHaveCount(0);
  await button(page, 'Cancel').click();
  await button(page, 'It stays there: give it a label').click();
  await button(page, 'Type the code instead').click();
  await page.getByLabel('Code on the label').fill(codes[2]!);
  await button(page, 'Use this code').click();
  await expect(page.getByText(/^Put things in places/)).toHaveCount(0);

  // The last bin gets its label, and then there is nothing left.
  await button(page, /^Bin 2/).click();
  await button(page, 'Type the code instead').click();
  await page.getByLabel('Code on the label').fill(codes[3]!);
  await button(page, 'Use this code').click();
  await expect(page.getByText(/^Nothing to do\./)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await button(page, 'Back to the places').click();
  await expect(button(page, 'Add a place')).toBeVisible();
  // Without a number when there is nothing to do.
  await expect(button(page, 'To do')).toBeVisible();
});

test('after a move, the page of a thing shows that it has moved', async ({ page }) => {
  const { email, db } = await make('Lou');
  const [home, id] = [randomUUID(), randomUUID()];
  const codes = (await listLabels(db, { batchId: await makeOwnLabels(db, 14) })).map((l) => l.code);
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  for (const [i, labelCode] of codes.entries())
    await addOwnPlace(db, {
      id: randomUUID(),
      kind: 'bin',
      name: `Bin ${i + 1}`,
      parentId: home,
      labelCode,
    });
  await addOwnThings(db, home, [{ id, title: 'Folders', size: 'small' }]);

  await signInWithCode(page, email);
  await page.goto(`/item/${id}`);
  // Moving comes first. A label is for something large.
  await expect(page.getByText('Is this a large item?')).toBeVisible();
  const [move, ask, label] = await Promise.all(
    [
      button(page, 'Move it'),
      page.getByText('Is this a large item?'),
      button(page, 'Put a label on it'),
    ].map(async (l) => (await l.boundingBox())!.y),
  );
  expect(move).toBeLessThan(ask!);
  expect(ask).toBeLessThan(label!);
  await button(page, 'Move it').click();
  // The last one is far down.
  await button(page, /^Bin 14/).click();
  const said = page.getByText('It is in Bin 14 now.');
  await expect(said).toBeInViewport({ ratio: 1 });
  // And not under the top part of the page.
  await expect(async () => {
    const [text, close] = [await said.boundingBox(), await button(page, 'Close').boundingBox()];
    expect(text!.y).toBeGreaterThan(close!.y + close!.height);
    expect(text!.y + text!.height).toBeLessThan(844);
  }).toPass({ timeout: 5_000 });
});
