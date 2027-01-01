/// <reference types="node" />
import { execFileSync, execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  acceptAgreement,
  addOwnPlace,
  addOwnThings,
  bookPickup,
  cancelPickup,
  createStorageClient,
  getLegalDocument,
  getPickupDates,
} from '@storage/api';
import { axe, openApp, signInWithCode, smallTargets } from './helpers';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });
const SITE = '10000000-0000-4000-a000-000000000002';

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
const box = (page: Page, name: RegExp) => page.getByRole('checkbox', { name });

/** Someone with a lamp and a rope at home, and three boxes and a chair booked for a pickup. */
async function someone() {
  const email = `dee-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Dee Lete' },
  });
  expect(made.error).toBeNull();
  await svc.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);
  const home = randomUUID();
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnThings(
    db,
    home,
    ['Lamp', 'Rope'].map((title) => ({ id: randomUUID(), title, size: 'small' as const })),
  );
  const pickupId = randomUUID();
  await bookPickup(db, {
    pickupId,
    siteId: SITE,
    date: (await getPickupDates(db, SITE, 1))[0]!,
    address: '12 Baker St, Nelson',
    things: ['Box 1', 'Box 2', 'Box 3', 'Chair'].map((title) => ({ id: randomUUID(), title })),
  });
  // The AI has looked at them all, and could not place any.
  execFileSync('docker', [
    ...'exec supabase_db_storage psql -U postgres -v ON_ERROR_STOP=1 -c'.split(' '),
    `update public.items set sort_guesses = '[]' where owner_id = '${made.data.user!.id}';
     delete from private.sort_queue q using public.items i
       where i.id = q.item_id and i.owner_id = '${made.data.user!.id}'`,
  ]);
  const left = async () =>
    (await db.from('items').select('title').order('title')).data?.map((i) => i.title);
  const pickup = async () =>
    (await db.from('pickups').select('status, pickup_items(item_id)').eq('id', pickupId).single())
      .data;
  return { email, db, pickupId, left, pickup };
}

test.describe('someone with things at home and on a pickup', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('deletes them from My stuff, from Check these and from their own page', async ({ page }) => {
    const { email, db, pickupId, left, pickup } = await someone();
    await signInWithCode(page, email);

    // Several at once.
    await button(page, 'Select things').click();
    await expect(button(page, 'Delete')).toBeDisabled();
    expect(await axe(page)).toEqual([]);
    expect(await smallTargets(page)).toEqual([]);
    await box(page, /Box 1/).click();
    await box(page, /Lamp/).click();
    await box(page, /Rope/).click();
    await box(page, /Rope/).click();
    await expect(box(page, /Box 1/)).toBeChecked();
    await expect(box(page, /Rope/)).not.toBeChecked();
    await button(page, 'Delete').click();
    await expect(page.getByText('Delete 2 things?')).toBeVisible();
    expect(await axe(page)).toEqual([]);
    expect(await smallTargets(page)).toEqual([]);
    await button(page, 'Yes, delete 2 things').click();
    await expect(page.getByText('2 things deleted.')).toBeVisible();
    await expect(button(page, /Lamp/)).toHaveCount(0);
    await expect(button(page, /Rope/)).toBeVisible();
    expect(await left()).toEqual(['Box 2', 'Box 3', 'Chair', 'Rope']);
    expect((await pickup())?.pickup_items).toHaveLength(3);

    // Where the AI could not place it.
    await button(page, /^Check these/).click();
    const card = page.getByRole('group', { name: 'Box 2', exact: true });
    await card.getByRole('button', { name: 'Delete it' }).click();
    await expect(card.getByText('Delete Box 2?')).toBeVisible();
    expect(await axe(page)).toEqual([]);
    expect(await smallTargets(page)).toEqual([]);
    await card.getByRole('button', { name: 'Keep it' }).click();
    await card.getByRole('button', { name: 'Delete it' }).click();
    await card.getByRole('button', { name: 'Yes, delete it' }).click();
    await expect(card).toHaveCount(0);
    await expect.poll(left).toEqual(['Box 3', 'Chair', 'Rope']);

    // Left from a pickup that was cancelled, on its own page.
    await cancelPickup(db, pickupId);
    await button(page, 'Back').click();
    await button(page, /Chair/).click();
    await button(page, 'Delete it').click();
    await expect(page.getByText('Delete Chair?')).toBeVisible();
    await button(page, 'Keep it').click();
    await button(page, 'Delete it').click();
    await button(page, 'Yes, delete it').click();
    await expect(page.getByRole('heading', { name: 'My stuff' })).toBeVisible();
    await expect(button(page, /Chair/)).toHaveCount(0);

    // And all that is left.
    await button(page, 'Select things').click();
    await button(page, 'Select all 2').click();
    await button(page, 'Delete').click();
    await button(page, 'Yes, delete 2 things').click();
    await expect.poll(left).toEqual([]);
  });
});

test('what we store cannot be deleted', async ({ page }) => {
  await openApp(page);
  await expect(button(page, /Stand mixer/)).toBeVisible();
  await page.route('**/rest/v1/items*', async (route) => {
    const response = await route.fetch();
    const body: unknown = await response.json();
    if (!Array.isArray(body)) return route.fulfill({ response });
    const more = { ...(body[0] as object), id: randomUUID(), title: 'Old box', status: 'expected' };
    return route.fulfill({ response, json: [more, ...(body as object[])] });
  });
  await page.reload();
  await button(page, 'Select things').click();
  await box(page, /Stand mixer/).click();
  await expect(button(page, 'Delete')).toBeDisabled();
  await expect(button(page, 'Move')).toBeDisabled();
  await expect(page.getByText(/What we have for you cannot be moved or deleted/)).toBeVisible();
  // With one that can be, only that one goes.
  await box(page, /Old box/).click();
  await button(page, 'Delete').click();
  await expect(page.getByText('Delete Old box?')).toBeVisible();
  await expect(page.getByText(/The other one stays\./)).toBeVisible();
  await button(page, 'Keep it').click();
  expect(await axe(page)).toEqual([]);
  await button(page, 'Cancel').click();
  await expect(button(page, /Stand mixer/)).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});
