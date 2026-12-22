import { expect, type Page } from '@playwright/test';
import { clearInbox, latestCode } from './mail';

export const STAFF_STATE = 'e2e/.auth/staff.json';

/** Sign in through the real email-code flow. Retries once if the per-address cooldown is still running. */
export async function signIn(page: Page, email: string, next = '/admin') {
  await clearInbox(email);
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email').fill(email);
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.getByRole('button', { name: 'Send me a code' }).click();
    const sent = await page
      .getByLabel('6-digit code')
      .waitFor({ timeout: 4000 })
      .then(
        () => true,
        () => false,
      );
    if (sent) break;
    await page.waitForTimeout(2000);
  }
  await expect(page.getByLabel('6-digit code')).toBeVisible();
  await page.getByLabel('6-digit code').fill(await latestCode(email));
  await page.getByRole('button', { name: 'Sign in' }).click();
}
