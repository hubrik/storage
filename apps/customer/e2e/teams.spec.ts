/// <reference types="node" />
import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { acceptAgreement, createStorageClient, getLegalDocument } from '@storage/api';
import { axe, closeThing, openApp, openFromMenu, signInWithCode, smallTargets } from './helpers';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });

test('Maya lets someone manage one bin, then look at everything, then takes them off', async ({
  page,
  browser,
}) => {
  const email = `sam-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Sam Helper' },
  });
  expect(made.error).toBeNull();
  await svc.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);

  // Leftovers from an earlier run would be on Maya's team.
  const maya = await svc.from('profiles').select('id').eq('email', 'maya@storage.test').single();
  await svc
    .from('team_members')
    .delete()
    .eq('owner_id', maya.data?.id ?? '');

  // Maya invites Sam to one bin.
  await openApp(page);
  await expect(page.getByRole('group', { name: 'Whose things' })).toHaveCount(0);
  await openFromMenu(page, 'Account');
  await page.getByRole('button', { name: 'Your team' }).click();
  await expect(page.getByRole('heading', { name: 'Your team', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Invite someone/ }).click();
  await page.getByLabel('Their email').fill('nope');
  await page.getByRole('button', { name: 'Send the invitation' }).click();
  await expect(page.getByText('Enter a valid email address.')).toBeVisible();
  await page.getByLabel('Their email').fill(email);
  await page.getByRole('radio', { name: /^Manage/ }).click();
  await page.getByRole('radio', { name: /^Shared spaces and some of mine/ }).click();
  await page.getByRole('checkbox', { name: /^Bin B-21/ }).click();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await page.getByRole('button', { name: 'Send the invitation' }).click();
  await expect(page.getByText(`We sent an invitation to ${email}.`)).toBeVisible();
  await expect(page.getByText('Waiting for them to say yes')).toBeVisible();
  await expect(page.getByText('Can manage Bin B-21')).toBeVisible();

  // Sam says yes, and sees that bin only.
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    viewport: { width: 390, height: 844 },
  });
  const sam = await context.newPage();
  await signInWithCode(sam, email);
  await expect(sam.getByText('Maya Customer invited you to their team')).toBeVisible();
  expect(await axe(sam)).toEqual([]);
  await sam.getByRole('button', { name: 'Join their team' }).click();
  await expect(sam.getByRole('heading', { name: 'Maya’s stuff' })).toBeVisible();
  await expect(sam.getByRole('button', { name: /Stand mixer/ })).toBeVisible();
  await expect(sam.getByRole('button', { name: /4-person tent/ })).toHaveCount(0);
  expect(await axe(sam)).toEqual([]);
  expect(await smallTargets(sam)).toEqual([]);

  // Sam changes the notes of one.
  await sam.getByRole('button', { name: /Box of books/ }).click();
  await sam.getByRole('button', { name: 'About it', exact: true }).click();
  await expect(sam.getByText('It belongs to Maya Customer.')).toBeVisible();
  await sam.getByRole('button', { name: 'Back', exact: true }).click();
  await sam.getByRole('button', { name: 'Add Notes', exact: true }).click();
  await sam.getByLabel('Notes for buyers').fill(`Mostly novels ${Date.now()}`);
  await expect(sam.getByText('Saved.')).toBeVisible();
  await sam.getByRole('button', { name: 'Back', exact: true }).click();
  await sam.getByRole('button', { name: 'Move it', exact: true }).click();
  await sam.getByRole('button', { name: 'Bring it home', exact: true }).click();
  await sam.getByRole('button', { name: 'Yes, bring it home' }).click();
  await expect(sam.getByRole('heading', { name: 'Maya’s stuff' })).toBeVisible();
  await sam.getByRole('button', { name: /Box of books/ }).click();
  await sam.getByRole('button', { name: 'Keep it stored instead' }).click();
  await expect(sam.getByText('Box of books stays stored.')).toBeVisible();
  await closeThing(sam);
  await openFromMenu(sam, 'Transfer');
  await sam.getByRole('button', { name: /^Pick up/ }).click();
  await expect(sam.getByText(/You see only some of what Maya Customer has/)).toBeVisible();
  await sam.getByRole('button', { name: 'Back' }).click();

  // Maya sees what Sam did, and changes it to looking at everything.
  await page.reload();
  await expect(page.getByText('Sam Helper kept Box of books in storage').first()).toBeVisible();
  await page.getByRole('button', { name: 'Change what they can do' }).click();
  await page.getByRole('radio', { name: /^Look/ }).click();
  await page.getByRole('radio', { name: /^Everything/ }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved what Sam Helper can do.')).toBeVisible();
  await expect(page.getByText('Can see everything')).toBeVisible();
  expect(await axe(page)).toEqual([]);

  await sam.getByRole('tab', { name: /Stuff/ }).click();
  await sam.getByRole('button', { name: /4-person tent/ }).click();
  // To look at it, there are two buttons.
  for (const name of [
    'Move it',
    'Label it',
    'Tag it',
    'Price it',
    'Sell it',
    'Add Notes',
    'Delete it',
  ])
    await expect(sam.getByRole('button', { name, exact: true })).toHaveCount(0);
  await expect(sam.getByRole('button', { name: 'Find it', exact: true })).toBeVisible();
  await expect(sam.getByRole('button', { name: 'Add a photo' })).toHaveCount(0);
  await sam.getByRole('button', { name: 'About it', exact: true }).click();
  await expect(sam.getByText(/lets you look at this/)).toBeVisible();
  expect(await axe(sam)).toEqual([]);
  await closeThing(sam);
  await openFromMenu(sam, 'Transfer');
  await sam.getByRole('button', { name: /^Pick up/ }).click();
  await expect(sam.getByText('No pickup is booked. Maya Customer can book one.')).toBeVisible();
  await sam
    .getByRole('group', { name: 'Whose things' })
    .getByRole('button', { name: 'Mine' })
    .last()
    .click();
  await expect(sam.getByRole('heading', { name: 'Book a pickup' })).toBeVisible();

  // Off the team, Sam only has their own.
  await page.getByRole('button', { name: 'Take off the team' }).click();
  await page.getByRole('button', { name: 'Yes, take them off' }).click();
  await expect(page.getByText('Sam Helper is off your team.')).toBeVisible();
  await sam.goto('/');
  await expect(sam.getByText('Store your stuff')).toBeVisible();
  await expect(sam.getByRole('group', { name: 'Whose things' })).toHaveCount(0);
  await context.close();
});
