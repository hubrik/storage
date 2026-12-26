import { expect, test, type Locator, type Page } from '@playwright/test';
import { axe, openApp } from './helpers';

const SCREEN = { width: 390, height: 844 };
const tabs = (page: Page) => page.getByRole('tablist');
const scroll = (page: Page, by: number) => page.mouse.wheel(0, by);
const top = async (l: Locator) => (await l.boundingBox())!.y;
const bottom = async (l: Locator) => {
  const box = (await l.boundingBox())!;
  return box.y + box.height;
};

/** Ready to scroll: the loading screen lies over the app for a moment. */
async function openStuff(page: Page) {
  await openApp(page);
  await expect(page.getByLabel('Search my stuff')).toBeVisible();
  await expect(page.getByLabel('STOR.IST. The art of keeping things.')).toHaveCount(0);
  await page.mouse.move(SCREEN.width / 2, SCREEN.height / 2);
}

test('the title and the tab bar slide away on the way down and come back on the way up', async ({
  page,
}) => {
  await openStuff(page);
  const title = page.getByRole('heading', { name: 'My stuff' });
  const search = page.getByLabel('Search my stuff');
  const before = { title: await top(title), tabs: await top(tabs(page)) };
  expect(before.tabs).toBeLessThan(SCREEN.height);

  await scroll(page, 60);
  // Along with the finger, not all at once.
  await expect.poll(() => top(title)).toBeCloseTo(before.title - 60, 0);
  await scroll(page, 440);
  await expect.poll(() => bottom(search)).toBeLessThanOrEqual(0);
  await expect.poll(() => top(tabs(page))).toBeGreaterThanOrEqual(SCREEN.height);
  expect(await axe(page)).toEqual([]);

  // A long way from the top.
  await scroll(page, -250);
  await expect.poll(() => top(title)).toBeCloseTo(before.title, 0);
  await expect.poll(() => top(tabs(page))).toBeCloseTo(before.tabs, 0);
  expect(await axe(page)).toEqual([]);
});

test('they come back when there is nothing left to scroll, and on another tab', async ({
  page,
}) => {
  await openStuff(page);
  const search = page.getByLabel('Search my stuff');
  const before = await top(tabs(page));
  await scroll(page, 500);
  await expect.poll(() => top(tabs(page))).toBeGreaterThanOrEqual(SCREEN.height);
  await search.fill('kayak');
  await expect.poll(() => top(tabs(page))).toBeCloseTo(before, 0);
  await expect(page.getByText(/^1 of \d+ things/)).toBeVisible();

  await page.getByRole('button', { name: 'Clear the search' }).click();
  await page.mouse.move(SCREEN.width / 2, SCREEN.height / 2);
  await scroll(page, 500);
  await expect.poll(() => top(tabs(page))).toBeGreaterThanOrEqual(SCREEN.height);
  await page.evaluate(() => window.history.pushState(null, '', '/shop'));
  await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')));
  await expect(page.getByRole('heading', { name: 'Shop' })).toBeVisible();
  await expect.poll(() => top(tabs(page))).toBeCloseTo(before, 0);
});
