import type { Locator, Page } from '@playwright/test';

/** Opens the list of places with this label and picks one, by the start of its line. */
export async function pickPlace(page: Page, within: Page | Locator, label: string, place: string) {
  await within.getByRole('button', { name: label }).click();
  const list = page.getByRole('listbox', { name: 'Places' }).filter({ visible: true });
  await list.locator(`[role=option][aria-label^="${place}"]`).first().click();
}
