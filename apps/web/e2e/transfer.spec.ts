// Transfer: the four choices, dropping things off, and collecting several things at once.
import { execSync } from 'node:child_process';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  cancelPickup,
  createStorageClient,
  getMyBookings,
  getMyOpenPickup,
  keepStored,
} from '@storage/api';
import { signIn } from './auth';

test.use({ storageState: { cookies: [], origins: [] } });

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; PUBLISHABLE_KEY: string };
/** The dev server builds a page on its first visit. */
const FIRST_VISIT = { timeout: 20_000 };
const WANTED = ['Box of books', 'Winter tires (4)'];

async function expectAccessible(page: Page) {
  await expect(page).toHaveTitle(/ · STOR\.IST$/);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
}

/** Whatever an earlier run, or this one, left behind. */
async function clean() {
  const db = createStorageClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false },
  });
  const { data } = await db.auth.signInWithPassword({
    email: 'maya@storage.test',
    password: 'password123',
  });
  const open = await getMyOpenPickup(db, data.user!.id);
  if (open) await cancelPickup(db, open.id);
  const wanted = await db.from('items').select('id').in('title', WANTED);
  for (const booking of await getMyBookings(db))
    for (const { item_id } of booking.items)
      if (wanted.data?.some((w) => w.id === item_id)) await keepStored(db, item_id);
}
test.beforeEach(clean);
test.afterAll(clean);

test('Transfer leads to all four, and each leads back', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, 'maya@storage.test', '/transfer');
  const title = page.getByRole('heading', { name: 'Transfer', level: 1 });
  await expect(title).toBeVisible(FIRST_VISIT);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([
    'Put in storage',
    'Retrieve from storage',
  ]);
  await expectAccessible(page);
  const main = page.getByRole('main');
  const menu = page.getByRole('navigation', { name: 'Main' });
  for (const [choice, heading] of [
    [/^Pick up/, 'Book a pickup'],
    [/^Drop off/, 'Book a drop-off'],
    [/^Deliver/, 'Have a bin delivered'],
    [/^Retrieve/, 'Retrieve your things'],
  ] as const) {
    await main.getByRole('link', { name: choice }).click();
    await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible(FIRST_VISIT);
    await expect(menu.getByRole('link', { name: 'Transfer' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await main.getByRole('link', { name: 'Transfer' }).click();
    await expect(title).toBeVisible();
  }
});

test('book a time to drop things off, see it, and cancel it', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, 'maya@storage.test', '/drop-off');
  await expect(page.getByRole('heading', { name: 'Book a drop-off' })).toBeVisible(FIRST_VISIT);
  await expect(page.getByLabel('Address')).toHaveCount(0);
  const nelson = page.getByRole('radio', { name: /Nelson/ });
  // Another test may have added a place.
  if (await nelson.count()) await nelson.first().check({ force: true });
  await page.getByRole('button', { name: 'One more: Boxes' }).click();
  const book = page.getByRole('button', { name: /^Book drop-off of / });
  await book.click();
  await expect(page.getByText('Pick a time.')).toBeVisible();
  await page.getByRole('radio', { name: /left$/ }).first().check();
  await expect(page.getByText(/^Dropping off is free\./)).toBeVisible();
  await expectAccessible(page);
  await book.click();
  await expect(page.getByRole('heading', { name: 'Your drop-off' })).toBeVisible();
  await expect(page.getByText(/^Booked for /)).toBeVisible();
  await expectAccessible(page);

  // It says so on Transfer, and there is no pickup next to it.
  const main = page.getByRole('main');
  await main.getByRole('link', { name: 'Transfer' }).click();
  await expect(main.getByRole('link', { name: /^Drop off Booked for / })).toBeVisible();
  await main.getByRole('link', { name: /^Pick up/ }).click();
  await expect(page.getByText(/^You can book a pickup once this drop-off/)).toBeVisible();
  await page.getByRole('button', { name: 'Cancel this drop-off' }).click();
  await page.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(page.getByRole('heading', { name: 'Book a pickup' })).toBeVisible();
  await expect(page.getByText(/^Drop-off cancelled\./)).toBeVisible();
});

test('collect two things in one go', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, 'maya@storage.test', '/retrieve');
  await page.getByRole('button', { name: 'Pick what you want first' }).click(FIRST_VISIT);
  await expect(page.getByText('Pick at least one.')).toBeVisible();
  for (const name of WANTED) await page.getByRole('checkbox', { name }).check();
  const collect = page.getByRole('button', { name: 'Collect 2 things' });
  await collect.click();
  await expect(page.getByText('Pick a time.')).toBeVisible();
  await page.getByRole('radio', { name: /left$/ }).first().check();
  await expectAccessible(page);
  await collect.click();
  await page.getByRole('button', { name: 'Yes, book it' }).click();
  await expect(page.getByText(/^Booked for /)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Booked', exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: WANTED[0] })).toHaveCount(0);
  await expectAccessible(page);
  await page.goto('/transfer');
  await expect(page.getByRole('link', { name: /^Retrieve Booked for / })).toBeVisible();

  // Changing it is on the page of the thing.
  await page.goto('/retrieve');
  await page.getByRole('link', { name: WANTED[0] }).click();
  await expect(page.getByText(/^Your time: /)).toBeVisible(FIRST_VISIT);
});
