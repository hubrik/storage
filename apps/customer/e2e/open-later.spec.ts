import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('what is not open yet is not in the app', async ({ page }) => {
  // The answer for someone new while storage and selling are closed. The database decides who that is.
  await page.route('**/rest/v1/rpc/my_openings', (route) =>
    route.fulfill({
      json: { storage: false, selling: false, money: false },
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  await page.goto('/');
  const button = (name: string | RegExp) =>
    page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
  const tabs = page.getByRole('tab').filter({ visible: true });
  await expect(tabs).toHaveText([/Stuff/, /Camera/, /Places/], { timeout: 30_000 });
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);

  await button('Menu').click();
  await expect(button('My stuff')).toBeVisible();
  for (const name of ['Transfer', 'Money', 'Shop']) await expect(button(name)).toHaveCount(0);
  await button('Camera').click();
  await expect(button('Type one without a photo')).toBeVisible();
  await expect(page.getByText('Skip the list, we pick it up')).toHaveCount(0);
  await button('Type one without a photo').click();
  await page.getByLabel('Name', { exact: true }).fill('Kite');
  await button('Choose where it goes').click();
  await expect(page.getByText('In STOR.IST storage')).toHaveCount(0);
});

test('a thing cannot be put up for sale before selling is open', async ({ page }) => {
  await page.route('**/rest/v1/rpc/my_openings', (route) =>
    route.fulfill({
      json: { storage: true, selling: false, money: false },
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  await page.goto('/');
  await page
    .getByRole('button', { name: /KitchenAid|mixer/i })
    .first()
    .click();
  await expect(page.getByText('What should happen to it?')).toBeVisible();
  await expect(page.getByRole('radio', { name: /^Keep it stored/ })).toBeVisible();
  await expect(page.getByRole('radio', { name: /^Bring it home/ })).toBeVisible();
  await expect(page.getByRole('radio', { name: /^Sell it/ })).toHaveCount(0);
});
