import { expect, test } from '@playwright/test';
import { clearInbox, latestCode } from './mail';

test('signed-out visitors are sent from /admin to sign-in', async ({ page }) => {
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fadmin/);
});

test('staff sign in with an email code and see their role', async ({ page }) => {
  await clearInbox();
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill('staff@storage.test');
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await expect(page.getByLabel('6-digit code')).toBeVisible();
  const code = await latestCode('staff@storage.test');
  await page.getByLabel('6-digit code').fill(code);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByText('You are signed in with the Staff role.')).toBeVisible();
});

test('customers cannot use the back office', async ({ page }) => {
  await clearInbox();
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill('maya@storage.test');
  await page.getByRole('button', { name: 'Send me a code' }).click();
  const code = await latestCode('maya@storage.test');
  await page.getByLabel('6-digit code').fill(code);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('This account is not on the Storage.ai team.')).toBeVisible();
});
