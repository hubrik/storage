import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { axe, onTop, openApp, smallTargets } from './helpers';

// The values are made up here, so this leaves the test data alone.
const VALUES: Record<string, { estimated_value: number; replacement_cost: number }> = {
  'Stand mixer': { estimated_value: 14000, replacement_cost: 52000 },
  'Sea kayak': { estimated_value: 95000, replacement_cost: 210000 },
};

// A request that is still being answered when a test ends would fail the next one.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

test('Money has both values, and a list for the insurer to download', async ({ page }) => {
  await page.route('**/rest/v1/items*', async (route) => {
    const response = await route.fetch();
    const body: unknown = await response.json();
    if (!Array.isArray(body)) return route.fulfill({ response, json: body });
    await route.fulfill({
      response,
      json: (body as { title: string }[]).map((r) => ({ ...r, ...VALUES[r.title] })),
    });
  });

  await openApp(page);
  await onTop(page.getByRole('tab', { name: 'Money' }));
  await expect(page.getByText('What your things are worth')).toBeVisible();
  await expect(page.getByText('$2,620')).toBeVisible();
  await expect(page.getByText(/To buy everything again, new\./)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  await page.getByRole('button', { name: /^Inventory for insurance/ }).click();
  const pdf = page.getByRole('button', { name: 'Download PDF with photos and receipts' });
  await expect(pdf).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  const [file] = await Promise.all([page.waitForEvent('download'), pdf.click()]);
  expect(file.suggestedFilename()).toMatch(/^stor-ist-inventory-.*\.pdf$/);
  expect((await readFile(await file.path())).subarray(0, 5).toString()).toBe('%PDF-');
  await expect(page.getByText(/^Your list is ready\./)).toBeVisible();

  const [sheet] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download spreadsheet' }).click(),
  ]);
  expect(await readFile(await sheet.path(), 'utf8')).toContain('2100.00,');
});
