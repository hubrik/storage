import { expect, test } from '@playwright/test';
import { signIn } from './auth';

test('signed-out visitors are sent from /admin to sign-in', async ({ page }) => {
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fadmin/);
});

test('customers are not told to sign in as the team', async ({ page }) => {
  for (const next of [
    '/stuff',
    '/transfer',
    '/pickups',
    '/drop-off',
    '/retrieve',
    '/money',
    '/insurance',
    '/places',
    '/account',
  ]) {
    await page.goto(next);
    await expect(page).toHaveURL(new RegExp(`/sign-in\\?next=%2F${next.slice(1)}$`));
    await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  }
});

test('staff sign in with an email code and see their role', async ({ page }) => {
  await signIn(page, 'staff@storage.test');
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByText('You are signed in with the Staff role.')).toBeVisible();
});

test('customers cannot use the back office', async ({ page }) => {
  await signIn(page, 'maya@storage.test');
  await expect(page.getByText('This account is not on the STOR.IST team.')).toBeVisible();
});

test('a code pasted with a space in it fills the six boxes and is submitted', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // Another person than the tests above: a second code to the same address has to wait.
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill('driver@storage.test');
  await page.getByRole('button', { name: 'Send me a code' }).click();
  const code = page.getByLabel('6-digit code');
  await code.click();
  await page.keyboard.type('12');
  await page.evaluate(() => navigator.clipboard.writeText('456 789'));
  await page.keyboard.press('ControlOrMeta+v');
  await expect(code).toHaveValue('456789');
  await expect(page.getByText('That code did not work.')).toBeVisible();
});
