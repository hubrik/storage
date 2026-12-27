// The pictures at the top of the home page, which change by themselves in a random order.
import { expect, test, type Page } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

const pictures = (page: Page) =>
  page.locator('section').filter({ has: page.getByRole('heading', { level: 1 }) });
/** The one picture a screen reader is told about, which is the one on top. */
const shown = (page: Page) => pictures(page).getByRole('img');

test('the pictures go through all ten, and can be paused', async ({ page }) => {
  test.setTimeout(150_000);
  await page.clock.install();
  await page.goto('/');
  const seen = new Set<string>();
  for (let i = 0; i < 10; i++) {
    await expect(shown(page)).toHaveCount(1);
    seen.add((await shown(page).getAttribute('alt')) ?? '');
    if (i === 9) break;
    const now = (await shown(page).getAttribute('alt')) ?? '';
    // The next picture has to be downloaded before its turn comes.
    await expect(async () => {
      await page.clock.runFor(7_000);
      expect(await shown(page).getAttribute('alt')).not.toBe(now);
    }).toPass();
  }
  expect(seen.size).toBe(10);

  await page.getByRole('button', { name: 'Pause the pictures' }).click();
  const paused = await shown(page).getAttribute('alt');
  await page.clock.runFor(30_000);
  await expect(shown(page)).toHaveAttribute('alt', paused ?? '');
  await expect(page.getByRole('button', { name: 'Play the pictures' })).toBeVisible();
});

test('the pictures stay still for someone who asked for less motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Play the pictures' })).toBeVisible();
  const first = await shown(page).getAttribute('alt');
  await page.clock.runFor(30_000);
  await expect(shown(page)).toHaveAttribute('alt', first ?? '');
});
