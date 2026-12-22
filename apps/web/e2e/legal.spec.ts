import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

test('visitors can read the agreement and privacy policy, and see how to delete an account', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Storage agreement' }).click();
  await expect(page.getByRole('heading', { name: 'Storage agreement', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What we cannot take' })).toBeVisible();

  await page.getByRole('link', { name: 'Privacy policy' }).click();
  await expect(page.getByRole('heading', { name: 'Privacy policy', level: 1 })).toBeVisible();

  await page.getByRole('link', { name: 'Delete your account' }).first().click();
  await expect(page.getByRole('heading', { name: 'Delete your Storage.ai account' })).toBeVisible();
  // An address with no account gets the same answer as one that has it.
  await page
    .getByLabel('The email you use for Storage.ai')
    .fill(`nobody-${Date.now()}@storage.test`);
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await expect(page.getByLabel('6-digit code')).toBeVisible();
});
