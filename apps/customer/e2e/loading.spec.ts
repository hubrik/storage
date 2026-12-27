import { expect, test } from '@playwright/test';

test('the logo and signature line show first, then the app', async ({ page }) => {
  await page.goto('/', { waitUntil: 'commit' });
  const picture = page.getByLabel('STOR.IST. The art of keeping things.');
  await expect(picture).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'My stuff' })).toBeVisible({ timeout: 20_000 });
  await expect(picture).toHaveCount(0);
});
