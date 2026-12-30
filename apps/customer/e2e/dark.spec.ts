// Dark mode: follows the phone, can be picked in the menu, and stays readable.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { axe, onTop, openApp, openFromMenu, smallTargets } from './helpers';

const DARK = 'rgb(1, 36, 22)';
const LIGHT = 'rgb(246, 245, 241)';

/** The colour behind the open screen, just under its top edge. */
const behind = (page: Page) =>
  page.evaluate(() => {
    for (const el of document.elementsFromPoint(4, 4)) {
      const colour = getComputedStyle(el).backgroundColor;
      if (colour !== 'rgba(0, 0, 0, 0)') return colour;
    }
  });

async function pick(page: Page, name: string) {
  await onTop(page.getByRole('button', { name: 'Menu', exact: true }));
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await menu.getByRole('radio', { name }).click();
  await expect(menu.getByRole('radio', { name })).toBeChecked();
  return menu;
}

async function close(menu: Locator) {
  await menu.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(menu).toHaveCount(0);
}

test('it follows the phone, until one is picked in the menu and kept', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  await expect.poll(() => behind(page)).toBe(DARK);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => behind(page)).toBe(LIGHT);

  const menu = await pick(page, 'Dark');
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await close(menu);
  await openApp(page);
  await expect.poll(() => behind(page)).toBe(DARK);

  for (const [tab, title] of [
    ['Places', 'My places'],
    ['Shop', 'Shop'],
  ] as const) {
    await page.getByRole('tab', { name: tab }).click();
    await expect(page.getByRole('heading', { name: title }).last()).toBeVisible();
    expect(await axe(page)).toEqual([]);
  }
  await openFromMenu(page, 'Transfer');
  await expect(page.getByRole('heading', { name: 'Transfer' }).last()).toBeVisible();
  expect(await axe(page)).toEqual([]);

  await close(await pick(page, 'Automatic'));
  await expect.poll(() => behind(page)).toBe(LIGHT);
});
