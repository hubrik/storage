import { expect, test } from '@playwright/test';
import { signIn } from './auth';

test('signed-out visitors are sent from /admin to sign-in', async ({ page }) => {
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fadmin/);
});

test('staff sign in with an email code and see their role', async ({ page }) => {
  await signIn(page, 'staff@storage.test');
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByText('You are signed in with the Staff role.')).toBeVisible();
});

test('customers cannot use the back office', async ({ page }) => {
  await signIn(page, 'maya@storage.test');
  await expect(page.getByText('This account is not on the Storage.ai team.')).toBeVisible();
});
