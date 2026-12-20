import { expect, test } from '@playwright/test';
import { STAFF_STATE, signIn } from './auth';

test.describe('pickups and collection in the back office', () => {
  test('staff give a booked pickup to a driver', async ({ browser }) => {
    const context = await browser.newContext({ storageState: STAFF_STATE });
    const page = await context.newPage();
    await page.goto('/admin');
    await page.getByRole('link', { name: 'Pickups' }).click();
    const jordan = page.getByRole('listitem').filter({ hasText: 'Jordan Customer' });
    await expect(jordan).toContainText('Kayak paddles');
    await jordan.getByLabel('Driver').selectOption({ label: 'Dee Driver' });
    await jordan.getByRole('button', { name: 'Save' }).click();
    await expect(jordan.getByText('Assigned.')).toBeVisible();
    await context.close();
  });

  test('staff see collection times but cannot add them', async ({ browser }) => {
    const context = await browser.newContext({ storageState: STAFF_STATE });
    const page = await context.newPage();
    await page.goto('/admin/collection');
    await expect(page.getByText(/of 6 booked/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add collection time' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Pick list for this day' }).first().click();
    await expect(page.getByRole('heading', { name: /Pick list for/ })).toBeVisible();
    await context.close();
  });

  test('an admin adds a collection time and removes it', async ({ page }) => {
    await signIn(page, 'admin@storage.test', '/admin/collection');
    await expect(page.getByRole('heading', { name: 'Collection' })).toBeVisible();
    const day = new Date(Date.now() + 2 * 86_400_000).toLocaleDateString('en-CA', {
      timeZone: 'America/Vancouver',
    });
    await page.getByLabel('Day', { exact: true }).fill(day);
    await page.getByLabel('From', { exact: true }).fill('16:00');
    await page.getByLabel('To', { exact: true }).fill('17:30');
    await page.getByLabel('Bookings').fill('2');
    await page.getByRole('button', { name: 'Add collection time' }).click();
    await expect(page.getByText('Added.')).toBeVisible();
    const added = page
      .getByRole('listitem')
      .filter({ hasText: '0 of 2 booked' })
      .filter({ hasText: '4:00' });
    await expect(added).toHaveCount(1);
    await added.getByRole('button', { name: 'Remove' }).click();
    await expect(added).toHaveCount(0);
  });
});
