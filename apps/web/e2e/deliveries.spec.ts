import { execSync } from 'node:child_process';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { cancelDelivery, createStorageClient, getMyOpenDelivery } from '@storage/api';
import { signIn, STAFF_STATE } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; PUBLISHABLE_KEY: string };

async function expectAccessible(page: Page) {
  await expect(page).toHaveTitle(/ · STOR\.IST$/);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
}

/** The dev server builds a page on its first visit. */
const FIRST_VISIT = { timeout: 20_000 };

// Whatever an earlier run left behind.
test.beforeEach(async () => {
  const db = createStorageClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false },
  });
  const { data } = await db.auth.signInWithPassword({
    email: 'maya@storage.test',
    password: 'password123',
  });
  const open = await getMyOpenDelivery(db, data.user!.id);
  if (open) await cancelDelivery(db, open.id);
});

test('Maya has a bin delivered, staff give it to a driver, and she cancels it', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await signIn(page, 'maya@storage.test', '/stuff');
  // From a thing in a bin with nothing for sale: other tests need what is for sale to stay so.
  await page.getByLabel(/^Search/).fill('Winter tires (4)');
  await page
    .getByRole('region', { name: 'Things' })
    .getByRole('link', { name: 'Winter tires (4)' })
    .click(FIRST_VISIT);
  await page.getByRole('radio', { name: /Bring it home/ }).check(FIRST_VISIT);
  const link = page.getByRole('link', { name: /^have all of Bin .* delivered$/ });
  const bin = /Bin \S+/.exec((await link.textContent())!)![0];
  await link.click();

  await expect(page.getByRole('heading', { name: 'Have a bin delivered' })).toBeVisible(
    FIRST_VISIT,
  );
  await expect(page.getByRole('checkbox', { name: new RegExp(`^${bin}`) })).toBeChecked();
  await expect(page.getByText('The delivery is $20, however many bins you pick.')).toBeVisible();
  const book = page.getByRole('button', { name: `Book delivery of ${bin} for $20` });
  await page.getByLabel('Address').fill('12 Baker St, Nelson');
  await book.click();
  await expect(page.getByText('Pick a day.')).toBeVisible();
  await page.getByRole('radio').first().check({ force: true });
  await expectAccessible(page);
  await book.click();

  await expect(page.getByRole('heading', { name: 'Your delivery' })).toBeVisible();
  await expect(page.getByText(/^Booked for /)).toBeVisible();
  await expectAccessible(page);

  const context = await browser.newContext({ storageState: STAFF_STATE });
  const office = await context.newPage();
  await office.goto('/admin/pickups');
  const stop = office
    .getByRole('listitem')
    .filter({ hasText: 'delivery' })
    .filter({ hasText: 'Maya' });
  await expect(stop).toContainText('Winter tires (4)');
  await expect(stop).toContainText('$20 on their bill');
  await stop.getByLabel('Driver').selectOption({ label: 'Dee Driver' });
  await stop.getByRole('button', { name: 'Save' }).click();
  await expect(stop.getByText('Assigned.')).toBeVisible();
  await expect(stop.getByRole('button', { name: 'Cancel this delivery' })).toBeVisible();
  await context.close();

  // The thing says when it comes, and is no longer to be collected.
  await page.goto('/stuff');
  await expect(page.getByRole('link', { name: /^Delivery \w+day/ }).first()).toBeVisible();
  await page.goto('/deliveries');
  await page.getByRole('button', { name: 'Cancel this delivery' }).click();
  await page.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(page.getByText('Delivery cancelled. Everything stays stored.')).toBeVisible();
});

test('an admin says what a delivery costs', async ({ page }) => {
  await signIn(page, 'admin@storage.test', '/admin/locations');
  await expect(page.getByRole('heading', { name: 'Locations' })).toBeVisible(FIRST_VISIT);
  // Not just the first one: a host's space is a site too, and has no deliveries.
  const nelson = page.locator('details', { hasText: 'Edit Nelson unit' });
  await expect(nelson.getByLabel(/^Price of a delivery/)).toHaveValue('20');
});
