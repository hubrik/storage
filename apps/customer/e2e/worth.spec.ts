import { expect, test } from '@playwright/test';
import { axe, openApp, smallTargets } from './helpers';

// The estimates are made up here, so this leaves the test data alone.
const ESTIMATES: Record<string, number> = { 'Stand mixer': 14000, 'Sea kayak': 95000 };

// A request that is still being answered when a test ends would fail the next one.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

test('what everything is worth shows at the top, and selling starts from the estimate', async ({
  page,
}) => {
  let left = 0;
  let total = 0;
  await page.route('**/rest/v1/items*', async (route) => {
    const response = await route.fetch();
    const body: unknown = await response.json();
    type Row = { title: string; status: string; list_price: number | null };
    const priced = (row: Row) => ({ ...row, estimated_value: ESTIMATES[row.title] ?? null });
    if (Array.isArray(body)) {
      const theirs = (body as Row[])
        .map(priced)
        .filter((r) => !['sold', 'handed_over', 'returned'].includes(r.status));
      const worth = theirs.map((r) => r.list_price ?? r.estimated_value);
      left = worth.filter((w) => w == null).length;
      total = worth.reduce<number>((sum, w) => sum + (w ?? 0), 0);
      await route.fulfill({ response, json: (body as Row[]).map(priced) });
    } else await route.fulfill({ response, json: priced(body as Row) });
  });

  await openApp(page);
  await expect(page.getByText('Estimated value')).toBeVisible();
  expect(total).toBeGreaterThanOrEqual(109000);
  await expect(page.getByText(`$${(total / 100).toLocaleString('en-CA')}`)).toBeVisible();
  await expect(page.getByText(new RegExp(`${left} things? (has|have) no price yet`))).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/stuff.png` });

  await page.getByRole('button', { name: /Stand mixer/ }).click();
  await expect(page.getByText('Estimated value $140')).toBeVisible();
  // Not theirs until they say so.
  await page.getByRole('button', { name: 'Price it', exact: true }).click();
  await expect(page.getByLabel('Asking price', { exact: true })).toHaveValue('');
  expect(await axe(page)).toEqual([]);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/item.png` });
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Sell it', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sell it for $140' })).toBeVisible();
});
