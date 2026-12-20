import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { createStorageClient } from '@storage/api';
import { STAFF_STATE } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; PUBLISHABLE_KEY: string };

test.use({ storageState: STAFF_STATE });

test('feedback from the customer app reaches the back office', async ({ page }) => {
  const maya = createStorageClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false },
  });
  await maya.auth.signInWithPassword({ email: 'maya@storage.test', password: 'password123' });
  const message = `Could the bill show the month? ${Date.now()}`;
  const { error } = await maya.rpc('send_feedback', {
    p_id: crypto.randomUUID(),
    p_message: message,
    p_screen: 'Account',
    p_app_version: '1.0.0',
  });
  expect(error).toBeNull();

  await page.goto('/admin/feedback');
  const row = page.getByRole('listitem').filter({ hasText: message });
  await expect(row).toContainText('maya@storage.test');
  await expect(row).toContainText('from Account');
  await row.getByRole('button', { name: 'Mark handled' }).click();
  await expect(
    page.getByRole('listitem').filter({ hasText: message }).getByRole('button'),
  ).toHaveCount(0);
});
