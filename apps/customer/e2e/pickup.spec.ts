import { expect, test, type Page } from '@playwright/test';
import {
  bringHome,
  cancelCollection,
  cancelPickup,
  getMyBookings,
  getMyOpenPickup,
  keepStored,
} from '@storage/api';
import { axe, openApp, smallTargets } from './helpers';
import { asMaya } from './jordan';

const heading = (page: Page, name: string) =>
  page.getByRole('heading', { name, exact: true }).filter({ visible: true });
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name }).filter({ visible: true });
const checks = async (page: Page) => {
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
};

// Whatever an earlier run left behind.
async function tidy() {
  const db = await asMaya();
  const open = await getMyOpenPickup(db, (await db.auth.getUser()).data.user!.id);
  if (open) await cancelPickup(db, open.id);
  for (const b of await getMyBookings(db)) {
    await cancelCollection(db, b.id);
    for (const i of b.items) await keepStored(db, i.item_id).catch(() => undefined);
  }
}
test.beforeEach(tidy);
test.afterAll(tidy);

test('Transfer asks which of the four, and each opens', async ({ page }) => {
  await openApp(page);
  await page.getByRole('tab', { name: 'Transfer' }).click();
  await expect(heading(page, 'Transfer')).toBeVisible();
  await expect(heading(page, 'Put in storage')).toBeVisible();
  await expect(heading(page, 'Retrieve from storage')).toBeVisible();
  await checks(page);
  for (const [choice, title] of [
    [/^Pick up/, 'Book a pickup'],
    [/^Deliver/, 'Have a bin delivered'],
    [/^Drop off/, 'Book a drop-off'],
    [/^Retrieve/, 'Retrieve your things'],
  ] as const) {
    await button(page, choice).click();
    await expect(heading(page, title)).toBeVisible();
    await button(page, 'Back').click();
    await expect(heading(page, 'Transfer')).toBeVisible();
  }
});

test('book a time to drop things off, see it, and cancel it', async ({ page }) => {
  await openApp(page);
  await page.getByRole('tab', { name: 'Transfer' }).click();
  await button(page, /^Drop off/).click();
  await expect(heading(page, 'Book a drop-off')).toBeVisible();
  await expect(page.getByLabel('Street address')).toHaveCount(0);
  // The title is there before the list is, which may hold things kept from an earlier test.
  await expect(button(page, /^(Add |One more: )Boxes$/)).toBeVisible();
  const remove = button(page, /^(Remove |One fewer: )/);
  while (await remove.count()) await remove.first().click();
  await button(page, 'Add Boxes').click();
  await button(page, 'Book drop-off of 1 thing').click();
  await expect(page.getByText('Pick a time.')).toBeInViewport();
  await page.getByRole('radio', { name: /left$/ }).first().click();
  await checks(page);
  await expect(page.getByText(/^Dropping off is free\./)).toBeVisible();
  await button(page, 'Book drop-off of 1 thing').click();
  await expect(heading(page, 'Your drop-off')).toBeVisible();
  await expect(page.getByText(/^Booked for /)).toBeVisible();
  await checks(page);

  // It says so on Transfer, and there is no pickup next to it.
  await button(page, 'Back').click();
  await expect(button(page, /^Drop off.*Booked for /)).toBeVisible();
  await button(page, /^Pick up/).click();
  await expect(heading(page, 'Your drop-off')).toBeVisible();
  await expect(page.getByText(/^You can book a pickup once this drop-off/)).toBeVisible();
  await button(page, 'Cancel this drop-off').click();
  await button(page, 'Yes, cancel it').click();
  await expect(heading(page, 'Book a pickup')).toBeVisible();
  await expect(page.getByText(/^Drop-off cancelled\./)).toBeVisible();
});

test('collect two things in one go', async ({ page }) => {
  // One that was already asked for, without a time.
  const db = await asMaya();
  const books = await db.from('items').select('id').eq('title', 'Box of books').single();
  await bringHome(db, books.data!.id);

  await openApp(page);
  await page.getByRole('tab', { name: 'Transfer' }).click();
  await button(page, /^Retrieve/).click();
  await button(page, 'Pick what you want first').click();
  await expect(page.getByText('Pick at least one.')).toBeVisible();
  await page.getByRole('checkbox', { name: /^Box of books/ }).click();
  await page.getByRole('checkbox', { name: /^Winter tires/ }).click();
  await button(page, 'Collect 2 things').click();
  await expect(page.getByText('Pick a time.')).toBeVisible();
  await page.getByRole('radio', { name: /left$/ }).first().click();
  await checks(page);
  await button(page, 'Collect 2 things').click();
  await button(page, 'Yes, book it').click();
  await expect(page.getByText(/^Booked for /)).toBeVisible();
  await expect(heading(page, 'Booked')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /^Box of books/ })).toHaveCount(0);
  await checks(page);

  // Changing it is on the thing's own page.
  await button(page, /^Box of books/).click();
  await expect(page.getByText(/^Your time: /)).toBeVisible();
  await button(page, 'Close').click();
  await button(page, 'Back').click();
  await expect(button(page, /^Retrieve.*Booked for /)).toBeVisible();
});
