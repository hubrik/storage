// Dark mode on every page outside the back office.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth';

test.use({ storageState: { cookies: [], origins: [] } });

const LIGHT = 'rgb(246, 245, 241)';
const DARK = 'rgb(1, 36, 22)';

async function expectReadable(page: Page) {
  await expect(page.locator('body')).toHaveCSS('background-color', DARK);
  // A title that has not streamed in yet is not what this is about.
  await expect(page).toHaveTitle(/STOR\.IST/);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`),
    page.url(),
  ).toEqual([]);
}

test('a visitor turns dark mode on, and it stays on', async ({ page }) => {
  test.setTimeout(90_000);
  const body = page.locator('body');
  const dark = page.getByRole('switch', { name: 'Dark mode' });
  await page.goto('/');
  await expect(body).toHaveCSS('background-color', LIGHT);
  await expect(dark).not.toBeChecked();
  await dark.click();
  await expect(dark).toBeChecked();
  await expect(body).toHaveCSS('background-color', DARK);
  for (const path of [
    '/',
    '/shop',
    '/search',
    '/how-it-works',
    '/about',
    '/sustainability',
    '/founder-letter',
    '/investors',
    '/contact',
    '/terms',
    '/get-the-app',
    '/create-account',
    '/sign-in?next=/stuff',
  ]) {
    await page.goto(path);
    await expect(dark).toBeChecked();
    await expectReadable(page);
  }
  await dark.click();
  await page.reload();
  await expect(body).toHaveCSS('background-color', LIGHT);
});

test.describe('on a device that is dark', () => {
  test.use({ colorScheme: 'dark' });

  test('the site is dark until someone chooses light', async ({ page }) => {
    const body = page.locator('body');
    const dark = page.getByRole('switch', { name: 'Dark mode' });
    await page.goto('/shop');
    await expect(body).toHaveCSS('background-color', DARK);
    await dark.click();
    await page.reload();
    await expect(dark).not.toBeChecked();
    await expect(body).toHaveCSS('background-color', LIGHT);
    // Back to what the device does: from here the site follows it again.
    await dark.click();
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(body).toHaveCSS('background-color', LIGHT);
  });

  test('so is a page that is not there', async ({ page }) => {
    const warnings: string[] = [];
    page.on('console', (m) => {
      if (m.text().includes('script tag')) warnings.push(m.text());
    });
    await page.goto('/items/00000000-0000-4000-a000-0000000000ff');
    await expect(page.locator('body')).toHaveCSS('background-color', DARK);
    await expect(page.getByRole('switch', { name: 'Dark mode' })).toBeChecked();
    expect(warnings).toEqual([]);
  });

  test('on a phone the switch is in the menu, and paper stays light', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('/');
    const dark = page.getByRole('switch', { name: 'Dark mode' });
    await expect(dark).toHaveCount(0);
    await page.getByRole('button', { name: 'Menu' }).click();
    await expect(dark).toBeChecked();
    await expectReadable(page);
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('body')).toHaveCSS('background-color', LIGHT);
  });

  test("a customer's pages are dark", async ({ page }) => {
    test.setTimeout(90_000);
    await signIn(page, 'maya@storage.test', '/stuff');
    await expect(page.getByRole('heading', { name: 'My stuff', level: 1 })).toBeVisible();
    for (const path of [
      '/stuff',
      '/transfer',
      '/pickups',
      '/drop-off',
      '/retrieve',
      '/money',
      '/places',
      '/account',
      '/account/team',
    ]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expectReadable(page);
    }
    await page.goto('/stuff');
    await page.getByRole('region', { name: 'Things' }).getByRole('link').first().click();
    await expect(page).toHaveURL(/\/stuff\/[0-9a-f-]{36}/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectReadable(page);
  });

  test('the back office stays light', async ({ page }) => {
    await signIn(page, 'admin@storage.test', '/admin');
    await expect(page.getByText('Back office').first()).toBeVisible();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.locator('body')).toHaveCSS('background-color', LIGHT);
  });
});
