import { expect, test } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { execSync } from 'node:child_process';
import { totp } from '../../../packages/api/integration/totp';

const MAILPIT = 'http://127.0.0.1:55324';
const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string };
const svc = createClient(status.API_URL, status.SECRET_KEY, { auth: { persistSession: false } });

/** The newest code sent to an address. The scheduler sends our own emails every minute. */
async function codeFor(email: string): Promise<string> {
  await svc.functions.invoke('send-emails', {
    body: {},
    headers: { Authorization: `Bearer ${status.SECRET_KEY}` },
  });
  for (let i = 0; i < 40; i++) {
    const { messages } = (await (
      await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)
    ).json()) as { messages: { ID: string }[] };
    if (messages[0]) {
      const body = (await (await fetch(`${MAILPIT}/api/v1/message/${messages[0].ID}`)).json()) as {
        Text: string;
      };
      const code = /\b(\d{6})\b/.exec(body.Text)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('No code arrived');
}

test('someone on the team edits their details, clocks in and out, and sees work and pay', async ({
  page,
}) => {
  const stamp = Date.now().toString(36);
  const email = `me-${stamp}@storage.test`;
  const second = `me-too-${stamp}@storage.test`;
  const made = await svc.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { full_name: 'Alex Before' },
  });
  if (made.error) throw made.error;
  const id = made.data.user.id;
  await svc.from('profiles').update({ role: 'driver' }).eq('id', id);
  await svc
    .from('site_members')
    .insert({ profile_id: id, site_id: '10000000-0000-4000-a000-000000000002' });

  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await page.getByLabel('6-digit code').fill(await codeFor(email));
  await page.getByRole('button', { name: 'Sign in' }).click();

  await page.getByRole('button', { name: 'Clock in' }).click();
  await expect(page.getByText(/^Clocked in since/)).toBeVisible();
  await page.getByRole('button', { name: 'My account' }).click();
  await expect(page.getByRole('heading', { name: 'My account' })).toBeVisible();

  await expect(page.getByText('Nelson unit', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Edit my details' }).click();
  await page.getByLabel('Name', { exact: true }).fill(' ');
  await page.getByRole('button', { name: 'Save my details' }).click();
  await expect(page.getByText('Enter your name')).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('Alex After');
  await page.getByLabel('Phone', { exact: true }).fill('250 555 0123');
  await page.getByLabel('Home address').fill('1 Baker St, Nelson');
  await page.getByLabel('Their name').fill('Kim');
  await page.getByLabel('Their phone').fill('250 555 0124');
  await page.getByRole('button', { name: 'Save my details' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  const { data: saved } = await svc
    .from('staff_members')
    .select('address, emergency_name, emergency_phone, profile:profiles(full_name, phone)')
    .eq('profile_id', id)
    .single();
  expect(saved).toEqual({
    address: '1 Baker St, Nelson',
    emergency_name: 'Kim',
    emergency_phone: '250 555 0124',
    profile: { full_name: 'Alex After', phone: '250 555 0123' },
  });

  // Another email, which becomes the one to sign in with.
  await page.getByRole('button', { name: 'Add an email' }).click();
  await page.getByLabel('Email to add').fill(second);
  await page.getByRole('button', { name: 'Send a code to it' }).click();
  await expect(page.getByText(`We sent a 6-digit code to ${second}`)).toBeVisible();
  await page.getByLabel('6-digit code').fill(await codeFor(second));
  await page.getByRole('button', { name: 'Add this email' }).click();
  await expect(page.getByText(`${second} was added.`)).toBeVisible();
  await page.getByRole('button', { name: 'Make main email' }).click();
  await page.getByRole('button', { name: 'Yes, make it my main email' }).click();
  await expect(page.getByText(`You now sign in with ${second}.`)).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByText('Alex After', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'My work' }).click();
  await expect(page.getByText('Pickups done')).toBeVisible();
  await page.getByRole('button', { name: '30 days' }).click();
  await expect(page.getByText('Same as the 30 days before').first()).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();

  await page.getByRole('button', { name: 'Clock out' }).click();
  await page.getByRole('button', { name: 'No break' }).click();
  await expect(page.getByText(/^Clocked out\./)).toBeVisible();
  await page.getByRole('button', { name: 'My hours and pay' }).click();
  await expect(page.getByText(/^This pay period so far/)).toBeVisible();
  await expect(page.getByText('No pay rate is set yet. Ask an admin.')).toBeVisible();
  await expect(page.getByText(/to \d+:\d\d/)).toBeVisible();
});

test('someone on the team sets up a second sign-in step when it is required', async ({ page }) => {
  const email = `step-${Date.now().toString(36)}@storage.test`;
  const made = await svc.auth.admin.createUser({ email, email_confirm: true });
  if (made.error) throw made.error;
  const id = made.data.user.id;
  await svc.from('profiles').update({ role: 'driver' }).eq('id', id);
  const signIn = async () => {
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', { name: 'Send me a code' }).click();
    await page.getByLabel('6-digit code').fill(await codeFor(email));
    await page.getByRole('button', { name: 'Sign in' }).click();
  };
  await svc.from('settings').update({ second_step_required: true }).eq('id', true);
  try {
    await page.goto('/');
    await signIn();
    await expect(page.getByText(/^Everyone on the team now signs in/)).toBeVisible();
    await expect(page.getByRole('button', { name: "Today's pickups" })).toHaveCount(0);
    await page.getByRole('button', { name: 'Set it up' }).click();
    await expect(
      page.getByRole('button', { name: 'Add it to my authenticator app' }),
    ).toBeVisible();
    const secret = await page.getByText(/^[A-Z2-7]{26,}$/).innerText();
    await page.getByLabel('6-digit code').fill(totp(secret));
    await page.getByRole('button', { name: 'Turn it on' }).click();
    await expect(page.getByRole('button', { name: "Today's pickups" })).toBeVisible();
  } finally {
    await svc.from('settings').update({ second_step_required: false }).eq('id', true);
  }
  await page.getByRole('button', { name: 'My account' }).click();
  await page.getByRole('button', { name: 'Second sign-in step' }).click();
  await expect(page.getByText(/^It is on\./)).toBeVisible();
  await svc.auth.admin.deleteUser(id);
});
