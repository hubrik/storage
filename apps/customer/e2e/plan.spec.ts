/// <reference types="node" />
import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { acceptAgreement, createStorageClient, getLegalDocument } from '@storage/api';
import { axe, signInWithCode, smallTargets } from './helpers';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });

test.use({ storageState: { cookies: [], origins: [] } });

// Buying needs an iPhone and the App Store: that is tried in TestFlight.
test('the plan is sold only on an iPhone, and one paid through Apple is changed there', async ({
  page,
}) => {
  const email = `ivy-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Ivy Garage' },
  });
  expect(made.error).toBeNull();
  const id = made.data.user!.id;
  await svc.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('id', id);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);

  await signInWithCode(page, email);
  await page.goto('/places');
  await expect(page.getByText('Free plan: 0 of 1 room and 0 of 50 things.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get Unlimited' })).toHaveCount(0);
  await page.goto('/places/plan');
  await expect(page.getByText(/^Free\. You use 0 of 1 room/)).toBeVisible();
  await expect(page.getByText(/a month|website/)).toHaveCount(0);

  const { error } = await svc.from('home_plans').insert({
    customer_id: id,
    source: 'apple',
    external_id: `apple_${id}`,
    status: 'active',
    price_cents: 1499,
    period_end: '2027-02-01T20:00:00Z',
  });
  expect(error).toBeNull();
  await page.goto('/places');
  await page.getByRole('button', { name: /^Your plan/ }).click();
  await expect(page.getByText(/^\$14\.99 a month\. The next payment is on/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open my Apple subscriptions' })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  await page.goto('/delete-account');
  await expect(page.getByText(/^You pay for Unlimited through Apple/)).toBeVisible();
});
