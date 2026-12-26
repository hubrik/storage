import { expect, test, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { STAFF_STATE } from './auth';

const NELSON = '10000000-0000-4000-a000-000000000002';

test.use({ storageState: STAFF_STATE });

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

test('the Where column opens the page of a bin, and the shelf it is on', async ({ page }) => {
  await page.goto('/admin/inventory?q=stand mixer');
  await page.getByRole('link', { name: 'B-21 · B3' }).click();
  await expect(heading(page, 'B-21')).toBeVisible();
  const items = page.getByRole('region', { name: '3 items' });
  await expect(items.getByRole('link')).toHaveText(['Box of books', "Kids' bike", 'Stand mixer']);

  // The shelf has its bins, and everything in them.
  await page
    .getByRole('navigation', { name: 'Where it is' })
    .getByRole('link', { name: 'B3' })
    .click();
  await expect(heading(page, 'B3')).toBeVisible();
  const bins = page.getByRole('region', { name: 'Bins' });
  await expect(bins.getByRole('listitem').filter({ hasText: 'B-21' })).toContainText('3 items');
  await expect(bins.getByRole('listitem').filter({ hasText: 'B-03' })).toContainText('free');
  const mixer = page.getByRole('row').filter({ hasText: 'Stand mixer' });
  await expect(mixer.getByRole('link', { name: 'B-21' })).toBeVisible();
  await mixer.getByRole('link', { name: 'Stand mixer' }).click();
  await expect(heading(page, 'Stand mixer')).toBeVisible();
});

test('Locations opens the page of a locker, with the bins on every shelf in it', async ({
  page,
}) => {
  await page.goto('/admin/locations');
  await page.getByRole('link', { name: 'Locker B', exact: true }).click();
  await expect(heading(page, 'Locker B')).toBeVisible();
  const bins = page.getByRole('list', { name: 'Bins and spots in B3' });
  await bins.getByRole('link', { name: 'B-21, in use' }).click();
  await expect(heading(page, 'B-21')).toBeVisible();
});

test('the map opens the page of a floor spot', async ({ page }) => {
  await page.goto(`/admin/map?place=${NELSON}`);
  await page
    .getByRole('group', { name: 'Map of Nelson unit' })
    .getByRole('link', { name: /^O-2, in use/ })
    .click();
  await page.getByRole('link', { name: 'Open the page of O-2' }).click();
  await expect(heading(page, 'O-2')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sea kayak' })).toBeVisible();
  await page.getByRole('link', { name: 'Show on the map' }).click();
  await expect(page.getByRole('region', { name: 'O-2' })).toBeVisible();
});

test('a location that is gone is not found', async ({ page }) => {
  const gone = await page.goto('/admin/locations/99999999-0000-4000-a000-000000000009');
  expect(gone?.status()).toBe(404);
  expect((await page.goto('/admin/locations/nothing'))?.status()).toBe(404);
});

test('staff add a photo and the size of a bin, and take the photo off again', async ({ page }) => {
  await page.goto('/admin/locations');
  await page.getByRole('link', { name: 'B-03', exact: true }).click();
  await expect(heading(page, 'B-03')).toBeVisible();
  const details = page.getByRole('region', { name: 'Photo and size' });
  await details.getByLabel('Photo of B-03').setInputFiles({
    name: 'bin.png',
    mimeType: 'image/png',
    buffer: PNG.sync.write(new PNG({ width: 80, height: 60 })),
  });
  await expect(details.getByText('Photo saved.')).toBeVisible();
  await expect(details.getByRole('button', { name: 'Change the photo' })).toBeVisible();
  await details.getByLabel('Width').fill('27');
  await details.getByLabel('Depth').fill('17');
  await details.getByLabel('Height').fill('12.4');
  await details.getByRole('button', { name: 'Save the size' }).click();
  await expect(details.getByText('27 × 17 × 12 in')).toBeVisible();

  // The shelf it is on shows it in the list.
  await page
    .getByRole('navigation', { name: 'Where it is' })
    .getByRole('link', { name: 'B3' })
    .click();
  await expect(heading(page, 'B3')).toBeVisible();
  const row = page.getByRole('region', { name: 'Bins' }).getByRole('listitem');
  await expect(row.filter({ hasText: 'B-03' }).locator('img')).toBeVisible();
  await row.getByRole('link', { name: 'B-03' }).click();
  await expect(heading(page, 'B-03')).toBeVisible();

  await details.getByRole('button', { name: 'Remove the photo' }).click();
  await expect(details.getByText('No photo of B-03 yet.')).toBeVisible();
  await details.getByLabel('Width').fill('');
  await details.getByLabel('Depth').fill('');
  await details.getByLabel('Height').fill('');
  await details.getByRole('button', { name: 'Save the size' }).click();
  await expect(details.getByText('Not measured yet.')).toBeVisible();
});
