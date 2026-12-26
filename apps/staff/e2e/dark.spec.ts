import { expect, test } from '@playwright/test';

const DARK = 'rgb(1, 36, 22)';
const LIGHT = 'rgb(246, 245, 241)';

test('dark follows the phone, also behind the logo when the app starts', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/', { waitUntil: 'commit' });
  const picture = page.getByLabel('STOR.IST. The art of keeping things.');
  await expect(picture).toBeVisible({ timeout: 60_000 });
  await expect(picture.locator('..')).toHaveCSS('background-color', DARK);
  await expect(picture).toHaveCount(0, { timeout: 20_000 });

  const behind = () =>
    page.evaluate(() => {
      for (const el of document.elementsFromPoint(4, 4)) {
        const colour = getComputedStyle(el).backgroundColor;
        if (colour !== 'rgba(0, 0, 0, 0)') return colour;
      }
    });
  await expect.poll(behind).toBe(DARK);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(behind).toBe(LIGHT);
});
