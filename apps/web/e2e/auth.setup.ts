import { expect, test as setup } from '@playwright/test';
import { STAFF_STATE, signIn } from './auth';

setup('sign in as staff once', async ({ page }) => {
  await signIn(page, 'staff@storage.test');
  await expect(page).toHaveURL(/\/admin$/);
  await page.context().storageState({ path: STAFF_STATE });
});
