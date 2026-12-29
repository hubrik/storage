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
const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
  auth: { persistSession: false },
});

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

test.use({ storageState: { cookies: [], origins: [] } });

test('a customer changes their name, adds an email and makes it the main one', async ({ page }) => {
  const stamp = Date.now();
  const first = `edit-${stamp}@storage.test`;
  const second = `edit-work-${stamp}@storage.test`;
  const made = await svc.auth.admin.createUser({
    email: first,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Edie Before' },
  });
  expect(made.error).toBeNull();
  await svc
    .from('profiles')
    .update({ onboarded_at: new Date().toISOString(), adult_at: new Date().toISOString() })
    .eq('email', first);

  await page.goto('/');
  await page.getByLabel('Email').fill(first);
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await page.getByLabel('6-digit code').fill(await codeFor(first));
  await openFromMenu(page, 'Account');

  // The storage agreement can be accepted here too, before there is anything to book.
  await page.getByRole('button', { name: 'Storage agreement' }).click();
  const agreement = page.getByRole('dialog');
  await agreement.getByRole('checkbox').click();
  await agreement.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(agreement.getByText('You have accepted this agreement.')).toBeVisible();
  await agreement.getByRole('button', { name: 'Close' }).click();
  await expect(agreement).toHaveCount(0);

  await page.getByRole('button', { name: 'Edit name, phone and emails' }).click();
  await expect(page.getByRole('heading', { name: 'Edit your account' })).toBeVisible();

  // Name and phone.
  await page.getByLabel('Name', { exact: true }).fill(' ');
  await page.getByRole('button', { name: 'Save name and phone' }).click();
  await expect(page.getByText('Enter your name')).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('Edie After');
  await page.getByLabel(/^Phone/).fill('250 555 0199');
  await page.getByRole('button', { name: 'Save name and phone' }).click();
  await expect(page.getByText('Saved')).toBeVisible();

  // Another email.
  await page.getByRole('button', { name: 'Add an email' }).click();
  await page.getByLabel('Email to add').fill(second);
  await page.getByRole('button', { name: 'Send a code to it' }).click();
  await expect(page.getByText(`We sent a 6-digit code to ${second}`)).toBeVisible();
  await page.getByLabel('6-digit code').last().fill('000000');
  await expect(page.getByText('That code did not work')).toBeVisible();
  await page
    .getByLabel('6-digit code')
    .last()
    .fill(await codeFor(second));
  await expect(page.getByText(`${second} was added.`)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // It becomes the main one, and the old one can go.
  await page.getByRole('button', { name: 'Make main email' }).click();
  expect(await axe(page)).toEqual([]);
  await page.getByRole('button', { name: 'Yes, make it my main email' }).click();
  await expect(page.getByText(`You now sign in with ${second}.`)).toBeVisible();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByText(`Remove ${first}?`)).toBeVisible();
  await page.getByRole('button', { name: 'Yes, remove it' }).click();
  await expect(page.getByText(`${first} was removed.`)).toBeVisible();

  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText('Edie After')).toBeVisible();
  await expect(page.getByText(second).first()).toBeVisible();
});
