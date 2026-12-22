/// <reference types="node" />
import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { createStorageClient } from '@storage/api';
import { axe, MAILPIT, smallTargets } from './helpers';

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

test('a new customer sees the welcome once, accepts the agreement, sends feedback, then deletes the account', async ({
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
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByRole('heading', { name: 'Welcome to Storage.ai' })).toBeVisible({
    timeout: 20_000,
  });
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'Sell what you no longer need' })).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'Bring things home any time' })).toBeVisible();
  await page.getByRole('button', { name: 'Get started' }).click();

  // The storage agreement has to be accepted, on purpose.
  await expect(page.getByRole('heading', { name: 'Storage agreement' })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText('This is a draft for testing.')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await page.getByRole('button', { name: 'Accept and continue' }).click();
  await expect(page.getByText('Tick the box to accept first.')).toBeVisible();
  await page.getByRole('checkbox').click();
  await page.getByRole('button', { name: 'Accept and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Your stuff' })).toBeVisible({ timeout: 20_000 });

  // Once only.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your stuff' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'Welcome to Storage.ai' })).toHaveCount(0);

  // Feedback from Account.
  await page.getByRole('tab', { name: /Account/ }).click();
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
