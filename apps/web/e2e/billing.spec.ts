import { expect, test } from '@playwright/test';
import { STAFF_STATE, signIn } from './auth';

test.describe('billing in the back office', () => {
  test('staff cannot see billing', async ({ browser }) => {
    const context = await browser.newContext({ storageState: STAFF_STATE });
    const page = await context.newPage();
    await page.goto('/admin/billing');
    await expect(page.getByText('Only admins see billing.')).toBeVisible();
    await page.goto('/admin/settings');
    await expect(page.getByRole('button', { name: 'Save settings' })).toHaveCount(0);
    await context.close();
  });

  test('an admin makes last month’s statements, adds a credit and checks the settings', async ({
    page,
  }) => {
    await signIn(page, 'admin@storage.test', '/admin/billing');
    await expect(page.getByRole('heading', { name: /Statements for/ })).toBeVisible();
    await page.getByRole('button', { name: /Make statements for/ }).click();
    await expect(page.getByText(/Made \d+ statements|already made/)).toBeVisible();
    await expect(page.getByRole('table', { name: /Statements for/ })).toBeVisible();

    const reason = `Goodwill ${Date.now()}`;
    await page.getByLabel('Customer').selectOption({ label: 'Maya Customer' });
    await page.getByLabel('Amount ($)').fill('5');
    await page.getByLabel('Reason', { exact: true }).fill(reason);
    await page.getByRole('button', { name: 'Add adjustment' }).click();
    await expect(page.getByText('Credit added.')).toBeVisible();
    await expect(page.getByText(`Maya Customer: credit $5, ${reason}`)).toBeVisible();

    await page
      .getByRole('navigation', { name: 'Back office' })
      .getByRole('link', { name: 'Settings' })
      .click();
    await expect(page.getByLabel('Bin, per month ($)')).toHaveValue('15.00');
    await expect(page.getByLabel('Commission (%)')).toHaveValue('30');
    await expect(page.getByLabel('Buyer return window (days)')).toHaveValue('14');
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.getByText(/Saved\./)).toBeVisible();
  });
});
