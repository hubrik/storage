import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { createStorageClient } from '@storage/api';
import { STAFF_STATE, signIn } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string };

test.describe('billing in the back office', () => {
  test('staff cannot see billing', async ({ browser }) => {
    const context = await browser.newContext({ storageState: STAFF_STATE });
    const page = await context.newPage();
    await page.goto('/admin/billing');
    await expect(page.getByText('Only admins see billing.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'AI use' })).toHaveCount(0);
    await page.goto('/admin/ai-use');
    await expect(page).toHaveURL(/\/admin$/);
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

  test('an admin sees what the AI was used for and what it cost', async ({ page }) => {
    const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
      auth: { persistSession: false },
    });
    const maya = '00000000-0000-4000-a000-000000000011';
    const { error } = await svc.from('ai_uses').insert({
      kind: 'suggestion',
      asked_by: maya,
      owner_id: maya,
      model: 'claude-opus-5-6',
      input_tokens: 5000,
      output_tokens: 500,
      cost_usd_micros: 30_000,
    });
    expect(error).toBeNull();

    await signIn(page, 'admin@storage.test', '/admin/billing');
    await page.getByRole('link', { name: 'AI use' }).click();
    await expect(page.getByRole('heading', { name: 'AI use', exact: true })).toBeVisible();
    const kinds = page.getByRole('table', { name: 'AI use by kind' });
    await expect(kinds.getByRole('row', { name: /Suggest from the photo/ })).toContainText('US$0.');
    const row = page.getByRole('table', { name: 'AI use by customer' }).getByRole('row', {
      name: /Maya Customer/,
    });
    await expect(row).toContainText('US$0.');
    await page.getByLabel('Month').selectOption({ index: 11 });
    await page.getByRole('button', { name: 'Show' }).click();
    await expect(page.getByText(/^Nothing in /)).toBeVisible();
  });
});
