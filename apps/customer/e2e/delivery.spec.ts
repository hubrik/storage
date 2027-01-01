import { expect, test } from '@playwright/test';
import { cancelDelivery, getMyOpenDelivery } from '@storage/api';
import { axe, openApp, openFromMenu, smallTargets } from './helpers';
import { asMaya } from './jordan';

// Whatever an earlier run left behind.
test.beforeEach(async () => {
  const db = await asMaya();
  const open = await getMyOpenDelivery(db, (await db.auth.getUser()).data.user!.id);
  if (open) await cancelDelivery(db, open.id);
});

test('pick a bin, have it delivered for a price, and cancel it', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: /^Have a bin delivered/ }).click();
  await expect(page.getByRole('heading', { name: 'Have a bin delivered' })).toBeVisible();
  await expect(page.getByLabel('Street address')).toBeVisible();
  await page.getByLabel('Street address').fill('12 Baker St, Nelson');

  await page.getByRole('button', { name: 'Pick a bin first' }).click();
  await expect(page.getByText('Pick at least one bin.')).toBeVisible();
  const bin = page.getByRole('checkbox', { name: /^Bin B-14: / });
  await bin.click();
  await expect(bin).toBeChecked();
  await page.getByRole('checkbox', { name: /^Bin B-09: / }).click();
  await expect(page.getByRole('button', { name: 'Book delivery of 2 bins for $20' })).toBeVisible();
  await page.getByRole('checkbox', { name: /^Bin B-09: / }).click();
  await expect(page.getByText('The delivery is $20, however many bins you pick.')).toBeVisible();
  await page.getByRole('button', { name: 'Book delivery of Bin B-14 for $20' }).click();
  await expect(page.getByText('Pick a day.')).toBeVisible();
  await page.getByRole('radio').first().click();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await page.getByRole('button', { name: 'Book delivery of Bin B-14 for $20' }).click();

  await expect(page.getByRole('heading', { name: 'Your delivery' })).toBeVisible();
  await expect(page.getByText(/^Booked for /)).toBeVisible();
  await expect(page.getByText(/· 12 Baker St, Nelson$/)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // The things in it say so, and can no longer be collected one by one.
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(
    page.getByRole('button', { name: /^Delivery .*Bin B-14, to your door/ }),
  ).toBeVisible();
  await page.getByRole('button', { name: /^Coming home · / }).click();
  await page
    .getByRole('button', { name: /Delivery (Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day/ })
    .last()
    .click();
  await expect(page.getByText(/^We bring it to your door on .*Bin B-14\.$/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Keep it stored instead' })).toHaveCount(0);
  await page.getByRole('button', { name: 'See the delivery' }).click();

  await page.getByRole('button', { name: 'Cancel this delivery' }).click();
  await page.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(page.getByText('Delivery cancelled. Everything stays stored.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Have a bin delivered' })).toBeVisible();
});

test('from one thing to its whole bin, and from Transfer', async ({ page }) => {
  await openApp(page);
  await page
    .getByRole('button', { name: /4-person tent/ })
    .last()
    .click();
  await page.getByRole('button', { name: 'Move it', exact: true }).click();
  const have = page.getByRole('button', { name: /^Have Bin .* delivered$/ });
  const name = /Bin \S+/.exec((await have.textContent())!)![0];
  await have.click();
  await expect(page.getByRole('checkbox', { name: new RegExp(`^${name}: `) })).toBeChecked();
  await page.getByRole('button', { name: 'Back' }).click();
  await openFromMenu(page, 'Transfer');
  await page.getByRole('button', { name: /^Deliver/ }).click();
  await expect(page.getByRole('heading', { name: 'Have a bin delivered' })).toBeVisible();
});
