// The page of a thing at home, with what the item screen of the app has: its main photo, its prices,
// a label of its own and deleting it.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  addMyPhoto,
  addOwnPlace,
  addOwnThings,
  createStorageClient,
  listLabels,
  makeOwnLabels,
} from '@storage/api';
import { PNG } from 'pngjs';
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

async function expectAccessible(page: Page) {
  await expect(page).toHaveTitle('Skis · STOR.IST');
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
}

test('main photo, prices, label and delete on the page of a thing', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const email = `robin-item-${Date.now()}@storage.test`;
  const made = await client(status.SECRET_KEY).auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Robin Garage' },
  });
  expect(made.error).toBeNull();
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  const [home, bin, skis, lamp] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const labels = await listLabels(db, { batchId: await makeOwnLabels(db, 3) });
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnPlace(db, {
    id: bin,
    kind: 'bin',
    name: 'Bin 1',
    parentId: home,
    labelCode: labels[0]!.code,
  });
  await addOwnThings(db, home, [{ id: skis, title: 'Skis', size: 'large', estimate: 10000 }]);
  await addOwnThings(db, bin, [{ id: lamp, title: 'Lamp', size: 'small' }]);
  const photos = [randomUUID(), randomUUID()];
  for (const [i, id] of photos.entries()) {
    const png = new PNG({ width: 80, height: 60 });
    png.data.fill(i ? 90 : 200);
    await addMyPhoto(db, skis, id, new Uint8Array(PNG.sync.write(png)).buffer);
  }
  const row = async () =>
    (
      await db
        .from('items')
        .select('list_price, floor_price, label_id')
        .eq('id', skis)
        .maybeSingle()
    ).data;

  await signIn(page, email, `/stuff/${skis}`);
  await expect(page.getByText('Estimated value $100')).toBeVisible(FIRST_VISIT);
  const parts = page.getByRole('main').getByRole('heading', { level: 2 });
  for (const [i, title] of ['Tags', 'Where it is', 'Sell it yourself', 'About it'].entries())
    await expect(parts.nth(i)).toHaveText(title);
  // Only where there is a camera to open.
  await expect(page.getByRole('button', { name: 'Take a photo' })).toBeHidden();
  await expectAccessible(page);

  // The other photo becomes the main one, and comes first.
  const before = await page
    .getByRole('button', { name: 'Show photo 1, the main photo' })
    .getAttribute('aria-pressed');
  expect(before).toBe('true');
  await expect(page.getByText(/^This is the main photo in your list\./)).toBeVisible();
  await page.getByRole('button', { name: 'Show photo 2' }).click();
  await page.getByRole('button', { name: 'Use as the main photo' }).click();
  await expect(page.getByText('This is the main photo now.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Use as the main photo' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Show photo 1, the main photo' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const { data: marked } = await db
    .from('item_photos')
    .select('id')
    .eq('item_id', skis)
    .eq('is_main', true)
    .single();
  expect(photos).toContain(marked!.id);

  // What we think it is worth shows in grey, until they type their own.
  await page.getByRole('button', { name: 'Change the details' }).click();
  const [asking, lowest] = [page.getByLabel('Asking price'), page.getByLabel('Lowest price')];
  await expect(asking).toHaveAttribute('placeholder', '100');
  await expect(lowest).toHaveAttribute('placeholder', '80');
  await asking.fill('90');
  await lowest.fill('95');
  await expect(page.getByText('This cannot be above the asking price.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
  await lowest.fill('70');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  expect(await row()).toMatchObject({ list_price: 9000, floor_price: 7000 });
  // Emptied is gone. The asking price stays.
  await page.getByRole('button', { name: 'Change the details' }).click();
  await lowest.fill('');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  expect(await row()).toMatchObject({ list_price: 9000, floor_price: null });

  // A label of its own: not one in use, and not just any text.
  const where = page.getByRole('region', { name: 'Where it is' });
  await expect(where.getByText('Is this a large item?')).toBeVisible();
  await where.getByRole('button', { name: 'Put a label on it' }).click();
  const code = where.getByLabel('Or type the code under it');
  const use = where.getByRole('button', { name: 'Use this label' });
  await expectAccessible(page);
  await code.fill('hello');
  await use.click();
  await expect(where.getByRole('alert')).toContainText('That is not one of our labels.');
  await code.fill(labels[0]!.code);
  await use.click();
  await expect(where.getByRole('alert')).toContainText('already on something else');
  await code.fill(labels[1]!.code);
  await use.click();
  await expect(where.getByText('The label is on it.')).toBeVisible();
  await expect(where.getByText('Is this a large item?')).toHaveCount(0);
  expect((await row())!.label_id).toBe(labels[1]!.id);
  await where.getByRole('button', { name: 'Give it another label' }).click();
  await expect(where.getByText(/The old label stops working/)).toBeVisible();

  // On a phone, with its camera.
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    storageState: await page.context().storageState(),
  });
  const small = await phone.newPage();
  await small.goto(`/stuff/${skis}`);
  await expect(small.getByRole('button', { name: 'Take a photo' })).toBeVisible(FIRST_VISIT);
  expect(
    await small.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true);
  await phone.close();

  // Asked first, then gone, and back to the list.
  await page.getByRole('button', { name: 'Delete it' }).click();
  const ask = page.getByRole('group', { name: 'Delete Skis?' });
  await expect(ask).toContainText('This cannot be undone.');
  await expectAccessible(page);
  await ask.getByRole('button', { name: 'Keep it' }).click();
  await expect(ask).toHaveCount(0);
  await page.getByRole('button', { name: 'Delete it' }).click();
  await ask.getByRole('button', { name: 'Yes, delete it' }).click();
  await expect(page).toHaveURL(/\/stuff$/);
  await expect(page.getByText('Lamp').first()).toBeVisible(FIRST_VISIT);
  await expect(page.getByText('Skis')).toHaveCount(0);
  expect(await row()).toBeNull();

  // What is in a bin is found by the label of the bin.
  await page.goto(`/stuff/${lamp}`);
  await expect(where.getByRole('link', { name: 'Bin 1' })).toBeVisible();
  await expect(where.getByRole('button', { name: /label/ })).toHaveCount(0);
});
