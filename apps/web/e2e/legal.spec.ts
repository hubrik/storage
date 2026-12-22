import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

test('visitors can read how the shop works, how returns work and how to reach us', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Shop' }).getByText('How it works').click();
  await expect(page.getByRole('heading', { name: 'What the condition means' })).toBeVisible();
  await page.getByRole('link', { name: 'How returns work' }).click();
  await expect(
    page.getByText(/The time starts when you collect it, not when you pay/),
  ).toBeVisible();
  await page.getByRole('navigation', { name: 'Shop' }).getByText('Contact').click();
  await expect(page.getByRole('heading', { name: 'Contact us', level: 1 })).toBeVisible();
});

test('visitors can read the agreement and privacy policy, and see how to delete an account', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Storage agreement' }).click();
  await expect(page.getByRole('heading', { name: 'Storage agreement', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What we cannot take' })).toBeVisible();

  await page.getByRole('link', { name: 'Buyer terms' }).click();
  await expect(page.getByRole('heading', { name: 'Buyer terms', level: 1 })).toBeVisible();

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
