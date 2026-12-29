import { execSync } from 'node:child_process';
import { expect, type Page } from '@playwright/test';
import { createStorageClient } from '@storage/api';
import { clearInbox, latestCode } from './mail';

export const STAFF_STATE = 'e2e/.auth/staff.json';

/** The people in most tests said long ago that they are 19 or older. */
async function saidAdult(email: string) {
  const status = JSON.parse(
    execSync('pnpm exec supabase status -o json', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }),
  ) as { API_URL: string; SECRET_KEY: string };
  const { error } = await createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  })
    .from('profiles')
    .update({ adult_at: new Date().toISOString() })
    .eq('email', email)
    .is('adult_at', null);
  if (error) throw new Error(error.message);
}

/** Sign in through the real email-code flow. Retries once if the per-address cooldown is still running. */
export async function signIn(page: Page, email: string, next = '/admin') {
  await saidAdult(email);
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
