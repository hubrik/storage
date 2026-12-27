import { expect, type Page } from '@playwright/test';
import { clearInbox, latestCode } from './mail';

export const STAFF_STATE = 'e2e/.auth/staff.json';

/** Sign in through the real email-code flow. Retries once if the per-address cooldown is still running. */
export async function signIn(page: Page, email: string, next = '/admin') {
  await clearInbox(email);
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email').fill(email);
  const code = page.getByLabel('6-digit code');
  await expect(async () => {
    // A slow first answer may have arrived since the last try, and then the button is gone.
    if (await code.isVisible()) return;
    await page.getByRole('button', { name: 'Send me a code' }).click({ timeout: 1000 });
    await code.waitFor({ timeout: 4000 });
  }).toPass({ intervals: [2000], timeout: 25_000 });
  await code.fill(await latestCode(email));
}
