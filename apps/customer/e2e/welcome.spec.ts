/// <reference types="node" />
import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { createStorageClient } from '@storage/api';
import { axe, MAILPIT, openFromMenu, smallTargets } from './helpers';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string };

async function codeFor(email: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(
      `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`,
    );
    const { messages } = (await res.json()) as { messages: { ID: string }[] };
    if (messages[0]) {
      const body = (await (await fetch(`${MAILPIT}/api/v1/message/${messages[0].ID}`)).json()) as {
        Text: string;
      };
      const code = /\b(\d{6})\b/.exec(body.Text)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('No sign-in code arrived');
}

// A brand-new household: not signed in, never seen the welcome.
test.use({ storageState: { cookies: [], origins: [] } });

test('a new customer sees the welcome once, accepts the agreement at the first booking, sends feedback, then deletes the account', async ({
  page,
}) => {
  const email = `welcome-${Date.now()}@storage.test`;
  const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const { error } = await svc.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { full_name: 'Wren Welcome' },
  });
  expect(error).toBeNull();

  await page.goto('/');
  // The privacy policy can be read before signing in.
  await page.getByRole('button', { name: 'Privacy policy' }).click();
  await expect(page.getByText('This is a draft for testing.')).toBeVisible();
  // It becomes a dialog once it has finished sliding in.
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await page.getByLabel('6-digit code').fill(await codeFor(email));

  // Their age comes first. Someone younger can leave, or delete the account.
  await expect(page.getByRole('heading', { name: 'One question first' })).toBeVisible({
    timeout: 20_000,
  });
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await expect(page.getByRole('heading', { name: 'Delete your account' })).toBeVisible();
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Tick the box if you are 19 or older.')).toBeVisible();
  await page.getByRole('checkbox', { name: 'I am 19 or older' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('heading', { name: 'Welcome to STOR.IST' })).toBeVisible({
    timeout: 20_000,
  });
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'A place for everything' })).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'Need more room?' })).toBeVisible();
  await page.getByRole('button', { name: 'Get started' }).click();

  // Straight in: the storage agreement waits until they want something stored.
  await expect(page.getByRole('heading', { name: 'My stuff' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'Storage agreement' })).toHaveCount(0);

  // Once only.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'My stuff' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'Welcome to STOR.IST' })).toHaveCount(0);

  // The first booking asks for it, and it has to be accepted on purpose.
  await page.getByRole('tab', { name: 'Transfer' }).click();
  await page.getByRole('button', { name: /^Drop off/ }).click();
  await page.getByRole('button', { name: 'Add Boxes' }).click();
  await page.getByRole('radio', { name: /left$/ }).first().click();
  await page.getByRole('button', { name: 'Book drop-off of 1 thing' }).click();
  const agreement = page.getByRole('dialog');
  await expect(agreement.getByRole('heading', { name: 'Storage agreement' })).toBeVisible();
  await expect(agreement.getByText('This is a draft for testing.')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  // Not now: nothing is booked, and the form is as they left it.
  await agreement.getByRole('button', { name: 'Not now' }).click();
  await expect(agreement).toHaveCount(0);
  await page.getByRole('button', { name: 'Book drop-off of 1 thing' }).click();
  await agreement.getByRole('button', { name: 'Accept and book' }).click();
  await expect(agreement.getByText('Tick the box to accept first.')).toBeVisible();
  await agreement.getByRole('checkbox').click();
  await agreement.getByRole('button', { name: 'Accept and book' }).click();
  await expect(page.getByRole('heading', { name: 'Your drop-off' })).toBeVisible();
  await expect(page.getByText(/^Booked for /)).toBeVisible();
  // Once only, also for the next booking.
  await page.getByRole('button', { name: 'Cancel this drop-off' }).click();
  await page.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(page.getByText(/^Drop-off cancelled\./)).toBeVisible();
  await page.getByRole('radio', { name: /left$/ }).first().click();
  await page.getByRole('button', { name: 'Book drop-off of 1 thing' }).click();
  await expect(page.getByText(/^Booked for /)).toBeVisible();
  await expect(agreement).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel this drop-off' }).click();
  await page.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(page.getByText(/^Drop-off cancelled\./)).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();

  // Feedback from Account.
  await openFromMenu(page, 'Account');
  await page.getByRole('button', { name: 'Send us feedback' }).click();
  await expect(page.getByRole('heading', { name: 'Send us feedback' })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  const message = `The pickup form was clear ${Date.now()}`;
  await page.getByLabel('Your message').fill(message);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Thank you. We read every message')).toBeVisible();
  const { data } = await svc.from('feedback').select('screen').eq('message', message).single();
  expect(data?.screen).toBe('Account');

  // Delete the account: nothing is stored, so it can go at once.
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await expect(page.getByRole('heading', { name: 'Delete your account' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete my account' }).last().click();
  expect(await axe(page)).toEqual([]);
  await page.getByRole('button', { name: 'Yes, delete it for good' }).click();
  await expect(page.getByRole('button', { name: 'Send me a code' })).toBeVisible({
    timeout: 20_000,
  });
  const { data: gone } = await svc.from('profiles').select('id').eq('email', email);
  expect(gone).toEqual([]);
});
