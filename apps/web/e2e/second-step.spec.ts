import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { createStorageClient } from '@storage/api';
import { signIn } from './auth';
import { totp } from '../../../packages/api/integration/totp';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string };

test('someone on the team turns on a second step, is asked for it, and an admin resets it', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const stamp = Date.now().toString(36);
  const email = `step-${stamp}@storage.test`;
  const made = await svc.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { full_name: `Stella ${stamp}` },
  });
  expect(made.error).toBeNull();
  const id = made.data.user!.id;
  await svc.from('profiles').update({ role: 'staff' }).eq('id', id);
  await svc
    .from('site_members')
    .insert({ profile_id: id, site_id: '10000000-0000-4000-a000-000000000002' });

  await signIn(page, email, '/admin');
  await page.getByRole('link', { name: 'Second sign-in step' }).click();
  await page.getByRole('button', { name: 'Set it up' }).click();
  await expect(page.getByAltText('QR code for your authenticator app')).toBeVisible();
  await page.getByText('I cannot scan it').click();
  const secret = (await page.locator('details span').innerText()).trim();
  const wrong = totp(secret) === '000000' ? '111111' : '000000';
  await page.getByLabel('6-digit code').fill(wrong);
  await page.getByRole('button', { name: 'Turn it on' }).click();
  await expect(page.getByText('That code did not work.', { exact: false })).toBeVisible();
  await page.getByLabel('6-digit code').fill(totp(secret));
  await page.getByRole('button', { name: 'Turn it on' }).click();
  await expect(page.getByText('It is on.', { exact: false })).toBeVisible();
  await page.getByRole('link', { name: 'Go to the back office' }).click();
  await expect(page).toHaveURL(/\/admin$/);

  // The next time, the emailed code alone opens nothing.
  const other = await browser.newContext({ baseURL: 'http://localhost:3100' });
  const next = await other.newPage();
  await signIn(next, email, '/admin');
  await expect(next).toHaveURL(/\/sign-in\/second-step$/);
  await next.goto('/admin/inventory');
  await expect(next).toHaveURL(/\/sign-in\/second-step$/);
  await next.getByLabel('6-digit code').fill(totp(secret, Date.now() + 30_000));
  await next.getByRole('button', { name: 'Continue' }).click();
  await expect(next).toHaveURL(/\/admin$/);

  const boss = await browser.newContext({ baseURL: 'http://localhost:3100' });
  const admin = await boss.newPage();
  await signIn(admin, 'admin@storage.test', `/admin/staff/${id}`);
  await admin.getByRole('button', { name: 'They lost their phone: reset it' }).click();
  await expect(admin.getByText('Not set up.', { exact: false })).toBeVisible();
  await other.close();
  await boss.close();
  await svc.auth.admin.deleteUser(id);
});
