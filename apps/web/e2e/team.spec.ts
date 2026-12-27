// My team on the website: inviting, answering, changing what someone can do, and leaving.
import { execSync } from 'node:child_process';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createStorageClient } from '@storage/api';
import { signIn } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string };
const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
  auth: { persistSession: false },
});
const FIRST_VISIT = { timeout: 20_000 };

async function expectAccessible(page: Page) {
  await expect(page).toHaveTitle('My team · STOR.IST');
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
}

async function openMyTeam(page: Page) {
  await page.getByRole('button', { name: /your account/ }).click();
  await page.getByRole('link', { name: 'My team' }).click();
  await expect(page.getByRole('heading', { name: 'My team', level: 1 })).toBeVisible(FIRST_VISIT);
}

test('Maya lets someone manage one bin, then look at everything, then takes them off', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const email = `sam-${Date.now()}@storage.test`;
  const made = await svc.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { full_name: 'Sam Helper' },
  });
  expect(made.error).toBeNull();
  // Leftovers from an earlier run would be on Maya's team.
  const maya = await svc.from('profiles').select('id').eq('email', 'maya@storage.test').single();
  await svc.from('team_members').delete().eq('owner_id', maya.data!.id);

  // The link is right under Account details.
  await signIn(page, 'maya@storage.test', '/stuff');
  await expect(page.getByRole('heading', { name: 'My stuff', level: 1 })).toBeVisible(FIRST_VISIT);
  await page.getByRole('button', { name: /your account/ }).click();
  await expect(page.locator('#user-menu').getByRole('listitem')).toHaveText([
    'Account details',
    'My team',
    'Connect your AI',
    'Your planFree',
    'Sign out',
  ]);
  await page.keyboard.press('Escape');
  await openMyTeam(page);
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Invite someone' }).click();
  const send = page.getByRole('button', { name: 'Send the invitation' });
  await page.getByLabel('Their email').fill('nope');
  await send.click();
  await expect(page.getByText('Enter a valid email address.')).toBeVisible();
  await page.getByLabel('Their email').fill(email);
  await page.getByRole('radio', { name: /^Manage/ }).check();
  await page.getByRole('radio', { name: /^Only some places/ }).check();
  await send.click();
  await expect(page.getByText('Pick at least one place, or choose Everything.')).toBeVisible();
  await expect(page.getByLabel('Their email')).toHaveValue(email);
  await page.getByRole('checkbox', { name: /^Bin B-21/ }).check();
  await expectAccessible(page);
  await send.click();
  await expect(page.getByText(`We sent an invitation to ${email}.`)).toBeVisible();
  await expect(page.getByText('Waiting for them to say yes')).toBeVisible();
  await expect(page.getByText('Can manage Bin B-21')).toBeVisible();

  // Sam says yes on the website, and sees that bin only.
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const sam = await context.newPage();
  await signIn(sam, email, '/stuff');
  await sam.getByRole('link', { name: 'Say yes or no' }).click(FIRST_VISIT);
  await expect(sam.getByText('Maya Customer invited you to their team')).toBeVisible(FIRST_VISIT);
  await expectAccessible(sam);
  await sam.getByRole('button', { name: 'Join their team' }).click();
  await expect(sam.getByText('You are on the team of Maya Customer.')).toBeVisible();
  await expect(sam.getByText('You can manage some of their things')).toBeVisible();
  await expectAccessible(sam);
  await sam.getByRole('link', { name: 'See their things' }).click();
  await expect(sam.getByRole('heading', { name: 'Maya Customer’s stuff' })).toBeVisible();
  await expect(sam.getByText('Stand mixer').first()).toBeVisible();
  await expect(sam.getByText('4-person tent')).toHaveCount(0);

  await page.reload();
  await page.getByRole('button', { name: 'Change what they can do (Sam Helper)' }).click();
  await expect(page.getByRole('checkbox', { name: /^Bin B-21/ })).toBeChecked();
  await page.getByRole('radio', { name: /^Look/ }).check();
  await page.getByRole('radio', { name: /^Everything/ }).check();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved what Sam Helper can do.')).toBeVisible();
  await expect(page.getByText('Can see everything')).toBeVisible();

  await page.getByRole('button', { name: 'Take off the team' }).click();
  await page.getByRole('button', { name: 'Keep it as it is' }).click();
  await page.getByRole('button', { name: 'Take off the team' }).click();
  await page.getByRole('button', { name: 'Yes, take them off' }).click();
  await expect(page.getByText('Sam Helper is off your team.')).toBeVisible();
  await expect(page.getByRole('list', { name: 'People on my team' })).toHaveCount(0);

  // Asked again: no thanks. And once more: yes, then leaves.
  for (const reply of ['No thanks', 'Join their team']) {
    await page.getByRole('button', { name: /^Invite someone/ }).click();
    await page.getByLabel('Their email').fill(email);
    await send.click();
    await expect(page.getByText(`We sent an invitation to ${email}.`)).toBeVisible();
    await sam.goto('/account/team');
    await sam.getByRole('button', { name: reply }).click();
    await expect(sam.getByRole('button', { name: reply })).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('Can see everything')).toHaveCount(reply === 'No thanks' ? 0 : 1);
  }
  await sam.getByRole('button', { name: 'Leave this team' }).click();
  await sam.getByRole('button', { name: 'Yes, leave' }).click();
  await expect(sam.getByText('You left the team of Maya Customer.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Invite someone', exact: true })).toBeVisible();
  await context.close();
});

test('people who work for us have no team of their own', async ({ page }) => {
  await signIn(page, 'staff@storage.test', '/account/team');
  await expect(page.getByText('You sign in with staff@storage.test.')).toBeVisible(FIRST_VISIT);
  await expect(page).toHaveURL(/\/account$/);
  await page.getByRole('button', { name: /your account/ }).click();
  await expect(page.getByRole('link', { name: 'Back office' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'My team' })).toHaveCount(0);
});
