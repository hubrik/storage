import { expect, test, type Locator, type Page } from '@playwright/test';
import { axe, openApp } from './helpers';

const top = async (l: Locator) => (await l.boundingBox())!.y;
const search = (page: Page) => page.getByLabel('Search my stuff');
const worth = (page: Page) => page.getByText('Estimated value', { exact: true });
const sorting = (page: Page) =>
  page.getByRole('button', { name: /^(Sort|Sorted|Sorting) with AI/ });

/** Across a card with a finger down, as far as it says. */
async function swipe(page: Page, card: Locator, by: number) {
  const box = (await card.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(195, y);
  await page.mouse.down();
  await page.mouse.move(195 + by / 2, y, { steps: 8 });
  await page.mouse.move(195 + by, y, { steps: 8 });
  // Held still, so that the distance counts and not the speed.
  await page.waitForTimeout(200);
  await page.mouse.up();
}

// The estimate and the thing without a category are made up here, so the test data stays as it is.
test.beforeEach(async ({ page }) => {
  await page.route('**/rest/v1/items*', async (route) => {
    const response = await route.fetch();
    const body: unknown = await response.json();
    if (!Array.isArray(body)) return route.fulfill({ response, json: body });
    await route.fulfill({
      response,
      json: (body as object[]).map((row) => ({
        ...row,
        estimated_value: 5000,
        category: null,
        subcategory: null,
      })),
    });
  });
  await page.route('**/rest/v1/rpc/my_sorting*', (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      json: { on: true, waiting: 0, sort_id: null, sorted_at: null },
    }),
  );
  await openApp(page);
  await expect(page.getByLabel('STOR.IST. The art of keeping things.')).toHaveCount(0);
  await expect(worth(page)).toBeVisible();
});

test('the cards are above the search, and one that is swiped away is back the next time', async ({
  page,
}) => {
  await expect(sorting(page)).toBeVisible();
  expect(await top(sorting(page))).toBeLessThan(await top(worth(page)));
  await expect
    .poll(async () => (await top(search(page))) - (await top(worth(page))))
    .toBeGreaterThan(0);
  expect(await axe(page)).toEqual([]);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/both.png` });

  // A short swipe puts it back, and does not open it.
  const before = await top(search(page));
  await swipe(page, sorting(page), 50);
  await expect(sorting(page)).toBeVisible();
  await expect(search(page)).toBeVisible();

  await swipe(page, sorting(page), -250);
  await expect(sorting(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'My stuff' })).toBeVisible();
  await expect.poll(() => top(search(page))).toBeLessThan(before);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/one.png` });
  await swipe(page, worth(page), 250);
  await expect(worth(page)).toHaveCount(0);
  await expect
    .poll(
      async () =>
        (await top(search(page))) - (await top(page.getByRole('heading', { name: 'My stuff' }))),
    )
    .toBeLessThan(90);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/none.png` });

  // Still gone on the way back from another tab.
  await page.getByRole('tab', { name: 'Shop' }).click();
  await page.getByRole('tab', { name: 'Stuff', exact: true }).click();
  await expect(search(page)).toBeVisible();
  await expect(worth(page)).toHaveCount(0);

  await openApp(page);
  await expect(worth(page)).toBeVisible();
  await expect(sorting(page)).toBeVisible();
});

test('the search stops under the title on the way down, then slides away with it', async ({
  page,
}) => {
  const title = page.getByRole('heading', { name: 'My stuff' });
  await expect(sorting(page)).toBeVisible();
  const start = { title: await top(title), search: await top(search(page)) };
  await page.mouse.move(195, 600);
  await page.mouse.wheel(0, 60);
  // The cards and the search go up, the title stays.
  await expect.poll(() => top(search(page))).toBeCloseTo(start.search - 60, 0);
  expect(await top(title)).toBeCloseTo(start.title, 0);

  await page.mouse.wheel(0, 700);
  await expect.poll(() => top(search(page))).toBeLessThan(0);
  await page.mouse.wheel(0, -200);
  await expect.poll(() => top(title)).toBeCloseTo(start.title, 0);
  await expect.poll(async () => (await top(search(page))) - start.title).toBeLessThan(90);
  await expect(worth(page)).not.toBeInViewport();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/docked.png` });

  // The other view starts at the top, cards included.
  await page.mouse.wheel(0, -2000);
  await expect.poll(() => top(search(page))).toBeCloseTo(start.search, 0);
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect.poll(() => top(search(page))).toBeCloseTo(start.search, 0);
});
