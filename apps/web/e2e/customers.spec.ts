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

test('an admin finds a customer and changes their name, phone and email', async ({ page }) => {
  test.setTimeout(90_000);
  const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const stamp = Date.now().toString(36);
  const wrong = `wrong-${stamp}@storage.test`;
  const right = `right-${stamp}@storage.test`;
  const made = await svc.auth.admin.createUser({
    email: wrong,
    email_confirm: true,
    user_metadata: { full_name: `Kit ${stamp}` },
  });
  expect(made.error).toBeNull();

  await signIn(page, 'admin@storage.test', '/admin');
  await page.getByRole('link', { name: 'Customers', exact: true }).click();
  await page.getByLabel('Search').fill(stamp);
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByText('1 customer', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: `Kit ${stamp}` }).click();

  const details = page.getByRole('region', { name: 'Details' });
  await details.getByLabel('Name').fill(`Kit Lee ${stamp}`);
  await details.getByLabel('Phone').fill('call me');
  await details.getByRole('button', { name: 'Save details' }).click();
  await expect(details.getByText('Enter a valid phone number')).toBeVisible();
  await expect(details.getByLabel('Name')).toHaveValue(`Kit Lee ${stamp}`);
  await details.getByLabel('Phone').fill('250 555 0123');
  await details.getByRole('button', { name: 'Save details' }).click();
  await expect(details.getByText('Saved.')).toBeVisible();
  await expect(page.getByRole('heading', { name: `Kit Lee ${stamp}` })).toBeVisible();

  const emails = page.getByRole('region', { name: 'Emails' });
  await emails.getByLabel('Main email').fill('maya@storage.test');
  await emails.getByRole('button', { name: 'Change email' }).click();
  await expect(emails.getByText('That email is already on another account')).toBeVisible({
    timeout: 20_000,
  });
  await emails.getByLabel('Main email').fill(right);
  await emails.getByRole('button', { name: 'Change email' }).click();
  await expect(
    emails.getByText(`Tell them to sign in with ${right}`, { exact: false }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(emails.getByLabel('Main email')).toHaveValue(right);
  await emails.getByRole('button', { name: `Remove ${wrong}` }).click();
  await expect(emails.getByRole('button', { name: `Remove ${wrong}` })).toHaveCount(0);

  const { data } = await svc
    .from('profiles')
    .select('full_name, phone, email')
    .eq('id', made.data.user!.id)
    .single();
  expect(data).toEqual({ full_name: `Kit Lee ${stamp}`, phone: '250 555 0123', email: right });
});

test.describe('as staff', () => {
  test.use({ storageState: STAFF_STATE });
  test('staff see a customer and their things, and cannot change them', async ({ page }) => {
    await page.goto('/admin/customers?q=maya%40storage');
    await page.getByRole('table').getByRole('link').first().click();
    await expect(page.getByText('Main email: maya@storage.test')).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Things' }).getByRole('link').first(),
    ).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(0);
  });
});
