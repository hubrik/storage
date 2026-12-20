import { expect, test } from '@playwright/test';
import { axe, openApp as signIn, smallTargets } from './helpers';

test('Maya sees her own things and her bill; the screens pass contrast and target-size checks', async ({
  page,
}) => {
  await signIn(page);
  await expect(page.getByText('Hi Maya,')).toBeVisible();
  await expect(page.getByText(/to pay/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Sea kayak/ })).toBeVisible();
  // Jordan's things are not here.
  await expect(page.getByText('Camping stove')).toHaveCount(0);

  await page.getByRole('button', { name: /^For sale · / }).click();
  await expect(page.getByRole('button', { name: /Snowboard and bindings/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Sea kayak/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^All · / }).click();

  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
});

test('sell an item, change its price, take it off sale', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: /4-person tent/ }).click();
  await expect(page.getByRole('heading', { name: '4-person tent' })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  await page.getByRole('radio', { name: /Sell it/ }).click();
  // A price kept from an earlier sale is offered again; otherwise $50.
  const confirm = page.getByRole('button', { name: /^Sell it for \$/ });
  const start = Number((await confirm.textContent())!.replace(/[^0-9]/g, ''));
  const dollars = (cents: number) =>
    `$${Math.floor(cents / 100)}${cents % 100 ? '.' + String(cents % 100).padStart(2, '0') : ''}`;
  await expect(
    page.getByText(`You get ${dollars(start * 70)} after the 30% selling fee`),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Raise your price by $5' }).click();
  const price = start + 5;
  await expect(
    page.getByText(`You get ${dollars(price * 70)} after the 30% selling fee`),
  ).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await page.getByRole('button', { name: `Sell it for $${price}` }).click();

  await expect(page.getByRole('heading', { name: 'Your stuff' })).toBeVisible();
  const tent = page.getByRole('button', { name: /4-person tent/ });
  await expect(tent).toContainText(`$${price} · for sale`);

  await tent.click();
  await page.getByRole('radio', { name: /Keep it stored/ }).click();
  await page.getByRole('button', { name: 'Take it off sale' }).click();
  await expect(page.getByRole('button', { name: /4-person tent/ })).toContainText('Bin B-14');
});

test('book a pickup, add to it, cancel it', async ({ page }) => {
  await signIn(page);
  await page.getByRole('tab', { name: /Book a pickup/ }).click();
  const heading = page.getByRole('heading', { name: /Book a pickup|Your pickup/ });
  await expect(heading).toBeVisible();
  if ((await heading.textContent()) === 'Your pickup') {
    await page.getByRole('button', { name: 'Cancel this pickup' }).click();
    await expect(page.getByRole('heading', { name: 'Book a pickup' })).toBeVisible();
  }
  await page.getByRole('radio').first().click();
  await page.getByLabel('Street address').fill('12 Baker St, Nelson');
  await page.getByLabel('Name of a thing').fill('Skis');
  await page.getByRole('radio', { name: 'Large' }).click();
  await page.getByRole('button', { name: 'Add to the list' }).click();
  await page.getByLabel('Name of a thing').fill('Lamp');
  await page.getByRole('button', { name: 'Add to the list' }).click();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await page.getByRole('button', { name: 'Book pickup of 2 things' }).click();

  await expect(page.getByRole('heading', { name: 'Your pickup' })).toBeVisible();
  await expect(page.getByText('Skis', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add photo of Lamp' })).toBeVisible();
  expect(await axe(page)).toEqual([]);

  await page.getByRole('button', { name: 'Cancel this pickup' }).click();
  await expect(page.getByRole('heading', { name: 'Book a pickup' })).toBeVisible();
});

test('bring something home at a booked time', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: /^Stored · / }).click();
  // Any stored thing except the tent, which the selling test uses.
  const card = page
    .getByRole('button', { name: /^Stored/ })
    .filter({ hasText: /Bin|spot/ })
    .filter({ hasNotText: '4-person tent' })
    .first();
  const name = (await card.locator('div[dir="auto"]').nth(1).textContent())!;
  await card.click();
  await page.getByRole('radio', { name: /Bring it home/ }).click();
  const slot = page.getByRole('radio', { name: /spots? left/ }).first();
  await slot.click();
  expect(await axe(page)).toEqual([]);
  await page.getByRole('button', { name: 'Book this time' }).click();
  await expect(page.getByRole('heading', { name: 'Your stuff' })).toBeVisible();
  await page.getByRole('button', { name: /^Coming home · / }).click();
  await expect(page.getByRole('button', { name: new RegExp(name) })).toBeVisible();
});

test('account: card, money from sales and past bills', async ({ page }) => {
  await signIn(page);
  await page.getByRole('tab', { name: /Account/ }).click();
  await expect(page.getByRole('heading', { name: 'Card for your bill' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Add a card|Change card/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Money from your sales' })).toBeVisible();
  await expect(page.getByText('Ready to pay out')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Past bills' })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
});
