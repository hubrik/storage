/// <reference types="node" />
// A label on an area: asked for on its page, added and changed there, and scanned to open it.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  acceptAgreement,
  addOwnPlace,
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

/** There is no camera in this browser, so the code is typed, as with a scratched label. */
async function useLabel(page: Page, code: string) {
  await button(page, 'Type the code instead').click();
  await page.getByLabel('Code on the label').filter({ visible: true }).fill(code);
  await button(page, 'Use this code').click();
}

test('an area asks for a label, gets one, and gets another', async ({ page }) => {
  const email = `lena-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const { error } = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Lena Miller' },
  });
  expect(error).toBeNull();
  await svc.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);
  const [home, closet, shelf] = [randomUUID(), randomUUID(), randomUUID()];
  const codes = (await listLabels(db, { batchId: await makeOwnLabels(db, 3) })).map((l) => l.code);
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnPlace(db, { id: closet, kind: 'locker', name: 'Grace Closet', parentId: home });
  await addOwnPlace(db, { id: shelf, kind: 'shelf', name: 'Shelf 1', parentId: closet });

  await signInWithCode(page, email);
  // A whole place does not ask, but can have one.
  await page.goto(`/places/${home}`);
  await expect(heading(page, 'Home')).toBeVisible();
  await expect(text(page, /has no label yet/)).toHaveCount(0);
  await button(page, 'Settings of Home').click();
  await expect(button(page, 'Add a label')).toBeVisible();

  await page.goto(`/places/${closet}`);
  await expect(text(page, 'This area has no label yet')).toBeVisible();
  await expect(button(page, 'Add things')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, 'Add a label').click();
  await expect(heading(page, 'Label for Grace Closet')).toBeVisible();
  await useLabel(page, codes[0]!);
  await expect(
    text(page, 'Grace Closet has a label now. Scan it to see what is in here.'),
  ).toBeVisible();
  await expect(text(page, /has no label yet/)).toHaveCount(0);

  await button(page, 'Settings of Grace Closet').click();
  await expect(button(page, 'Add a label')).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, 'Change the label').click();
  await expect(text(page, /The old label stops working/)).toBeVisible();
  await useLabel(page, codes[1]!);
  await expect(
    text(page, 'Grace Closet has a new label now. The old one stopped working.'),
  ).toBeVisible();

  // A scan opens it. A blank one can go on the shelf that has none.
  await page.goto('/places/scan');
  await useLabel(page, codes[1]!);
  await expect(heading(page, 'Grace Closet')).toBeVisible();
  await page.goto('/places/scan');
  await useLabel(page, codes[2]!);
  await expect(heading(page, 'A new label')).toBeVisible();
  await button(page, 'Replace').click();
  await button(page, /^Shelf 1 Locker/).click();
  await expect
    .poll(async () => (await db.rpc('own_places')).data?.find((p) => p.id === shelf)?.label)
    .toBe(codes[2]);
});
