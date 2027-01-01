// Things at home: to another place there, and on the list for a pickup to our storage.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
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
import { signIn } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });
/** The dev server builds a page on its first visit. */
const FIRST_VISIT = { timeout: 20_000 };

async function expectAccessible(page: Page, title: string) {
  await expect(page).toHaveTitle(`${title} · STOR.IST`);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
}

test('things at home move to a bin, and go on the pickup list and into a pickup', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const email = `robin-move-${Date.now()}@storage.test`;
  const made = await client(status.SECRET_KEY).auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Robin Garage' },
  });
  expect(made.error).toBeNull();
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);
  const [label] = await listLabels(db, { batchId: await makeOwnLabels(db, 1) });
  const [home, garage, bin] = [randomUUID(), randomUUID(), randomUUID()];
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnPlace(db, { id: garage, kind: 'locker', name: 'Garage', parentId: home });
  await addOwnPlace(db, {
    id: bin,
    kind: 'bin',
    name: 'Bin 1',
    parentId: garage,
    labelCode: label!.code,
  });
  // Without a label nothing can go in it, so it is not offered.
  await addOwnPlace(db, { id: randomUUID(), kind: 'bin', name: 'Bin 2', parentId: garage });
  await addOwnPlace(db, { id: randomUUID(), kind: 'floor', name: 'Attic', parentId: home });
  await addOwnThings(db, garage, [
    { id: randomUUID(), title: 'Boots', size: 'small' },
    { id: randomUUID(), title: 'Camp stove', size: 'small' },
    { id: randomUUID(), title: 'Kayak', size: 'oversized' },
  ]);

  await signIn(page, email, `/places/${garage}`);
  const inside = page.getByRole('region', { name: 'What is in it' });
  await expect(inside.getByRole('link', { name: 'Kayak' })).toBeVisible(FIRST_VISIT);
  await expect(inside.getByLabel('To another place at home')).toHaveCount(0);

  // The kayak is too big for a bin, so with it chosen no bin is offered.
  await inside.getByLabel('Choose all 3 things').check();
  await expect(inside.getByText('Move 3 things')).toBeVisible();
  // In a short list the box stands under the things, also when the window ends above it.
  const size = page.viewportSize()!;
  const last = (await inside.getByRole('listitem').last().boundingBox())!;
  await page.setViewportSize({ width: size.width, height: Math.ceil(last.y + last.height) });
  const box = (await inside.getByRole('group', { name: 'Move 3 things' }).boundingBox())!;
  const above = (await inside.getByRole('listitem').last().boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(above.y + above.height);
  await page.setViewportSize(size);
  const to = inside.getByLabel('To another place at home');
  await inside.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(inside.getByRole('alert')).toHaveText('Choose where it goes.');
  await to.click();
  const options = page.getByRole('listbox', { name: 'Places' }).getByRole('option');
  await expect(options).toHaveText(['Home', 'Attic']);
  await page.keyboard.press('Escape');
  await expect(options).toHaveCount(0);
  await expect(to).toBeFocused();
  await inside.getByLabel('Choose Kayak').uncheck();

  // Each place under what it is in. The garage is where they are, so it is only a heading.
  await to.click();
  await expect(options).toHaveText(['Home', 'Attic', 'Garage', 'Bin 1', 'Bin 2']);
  await expect(options.filter({ hasText: 'Garage' })).toBeDisabled();
  await expectAccessible(page, 'Garage');
  const search = page.getByRole('combobox', { name: 'Find a place' });
  await expect(search).toBeFocused();
  await search.fill('nowhere');
  await expect(page.getByText('No place found.')).toBeVisible();
  await search.fill('garage bin');
  await expect(options).toHaveText(['Home', 'Garage', 'Bin 1', 'Bin 2']);
  await expect(page.getByRole('option', { name: 'Bin 1, Garage, Home' })).toHaveAttribute(
    'data-active',
    'true',
  );
  await search.press('Enter');
  await expect(to).toContainText('Bin 1, Garage, Home');
  await inside.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(inside.getByRole('status')).toHaveText('2 things are now in Bin 1, Garage, Home.');
  await expect(inside.getByRole('link', { name: 'Boots' })).toHaveCount(0);

  // All that is in the garage, also what is in the bin, on the pickup list.
  const change = page.getByRole('region', { name: 'Change this area' });
  await change.getByRole('button', { name: 'Put all 3 things in it on the pickup list' }).click();
  await expect(change.getByText('3 things are on the pickup list.')).toBeVisible();
  await expect(change.getByRole('button', { name: /^Take all 3 things off/ })).toBeVisible();
  await expect(inside.getByText('On the pickup list', { exact: true })).toBeVisible();
  // Only the bin is marked, not the kayak that stands in the garage.
  await expect(inside.getByText(/No label yet/)).toHaveCount(1);

  // One thing, on its own page: off the list, on it again, and to another place.
  await inside.getByRole('link', { name: 'Kayak' }).click();
  const move = page.getByRole('region', { name: 'Where it is' });
  await move.getByRole('button', { name: 'Take off the pickup list' }).click(FIRST_VISIT);
  await expect(move.getByRole('status')).toHaveText('Kayak is off the pickup list.');
  await expect(move.getByRole('link', { name: 'Go to the pickup' })).toHaveCount(0);
  await expectAccessible(page, 'Kayak');
  await move.getByLabel('To another place at home').click();
  await page.getByRole('option', { name: 'Home', exact: true }).click();
  await move.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(move.getByRole('status')).toHaveText('Kayak is now in Home.');
  await expect(page.getByRole('link', { name: 'Home', exact: true })).toBeVisible();
  await move.getByRole('button', { name: 'Put on the pickup list' }).click();
  await expect(move.getByRole('status')).toHaveText('Kayak is on the pickup list.');

  // The pickup starts with what is on the list. What is taken off it stays at home.
  await move.getByRole('link', { name: 'Go to the pickup' }).click();
  await expect(page.getByRole('heading', { name: 'Book a pickup' })).toBeVisible(FIRST_VISIT);
  await page.getByRole('button', { name: 'Remove Boots' }).click();
  await page.getByRole('group', { name: 'Day' }).locator('label').first().click();
  await page.getByLabel('Address').fill('12 Baker St, Nelson');
  await page.getByRole('button', { name: 'Book pickup of 2 things' }).click();
  await expect(page.getByRole('heading', { name: 'Your pickup' })).toBeVisible();
  await expect(page.getByText('Kayak', { exact: true })).toBeVisible();

  await page.goto(`/places/${home}`);
  await expect(page.getByText('2 things from here are booked for a pickup')).toBeVisible();
  await page.goto(`/places/${bin}`);
  await expect(inside.getByRole('link', { name: 'Boots' })).toBeVisible();
  await expect(inside.getByRole('link', { name: 'Camp stove' })).toHaveCount(0);
});
