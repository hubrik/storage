import { expect, test, type Locator, type Page } from '@playwright/test';
import { axe, openApp, openFromMenu, signInWithCode } from './helpers';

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

test('they slide on the way down when a list was reloaded under them', async ({ page }) => {
  await openStuff(page);
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await page.mouse.move(SCREEN.width / 2, SCREEN.height / 2);
  await scroll(page, 500);
  await expect.poll(() => top(tabs(page))).toBeGreaterThanOrEqual(SCREEN.height);
});

test('a screen with a Back button does the same with its title', async ({ page }) => {
  await openStuff(page);
  await openFromMenu(page, 'Transfer');
  await page.getByRole('button', { name: /^Deliver/ }).click();
  // Low, so that there is something to scroll.
  await page.setViewportSize({ width: SCREEN.width, height: 320 });
  const title = page.getByRole('heading', { name: 'Have a bin delivered' });
  await expect(title).toBeVisible();
  await expect(page.getByLabel('Street address')).toBeVisible();
  const before = await top(title);
  await page.mouse.move(SCREEN.width / 2, 250);
  await scroll(page, 400);
  await expect.poll(() => bottom(title)).toBeLessThanOrEqual(0);
  await scroll(page, -120);
  await expect.poll(() => top(title)).toBeCloseTo(before, 0);
  expect(await axe(page)).toEqual([]);
});

test('the close button of a thing comes back on the way up', async ({ page }) => {
  await openStuff(page);
  await page.getByRole('button', { name: /kayak/i }).first().click();
  const close = page.getByRole('button', { name: 'Close', exact: true });
  await expect(close).toBeVisible();
  // The page is short, so it only scrolls on a small screen.
  await expect(page.getByRole('button', { name: 'Delete it', exact: true })).toBeVisible();
  await page.setViewportSize({ width: SCREEN.width, height: 420 });
  const before = await top(close);
  await page.mouse.move(SCREEN.width / 2, 250);
  await scroll(page, 400);
  await expect.poll(() => bottom(close)).toBeLessThanOrEqual(0);
  await scroll(page, -200);
  await expect.poll(() => top(close)).toBeCloseTo(before, 0);
  await close.click();
  await expect(page.getByLabel('Search my stuff')).toBeVisible();
});

test.describe('right after signing in', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test('the bars slide on the first tab', async ({ page }) => {
    await signInWithCode(page, 'jordan@storage.test');
    await expect(page.getByLabel('Search my stuff')).toBeVisible();
    await expect(page.getByLabel('STOR.IST. The art of keeping things.')).toHaveCount(0);
    await page.setViewportSize({ width: SCREEN.width, height: 420 });
    await page.mouse.move(SCREEN.width / 2, 250);
    await scroll(page, 400);
    await expect.poll(() => top(tabs(page))).toBeGreaterThanOrEqual(420);
  });
});
