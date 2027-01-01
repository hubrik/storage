/// <reference types="node" />
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { addOwnPlace, addOwnThings, createStorageClient } from '@storage/api';
import { axe, openPart, part, signInWithCode, smallTargets } from './helpers';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });

test.use({ storageState: { cookies: [], origins: [] } });

test('the three prices of a thing at home can be seen, changed and emptied', async ({ page }) => {
  const email = `pru-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Pru Price' },
  });
  expect(made.error).toBeNull();
  await svc.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  const [home, id] = [randomUUID(), randomUUID()];
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  // As a photo gives them when a thing is added.
  await addOwnThings(db, home, [
    { id, title: 'Camp stove', size: 'medium', estimate: 3000, replacement: 12900 },
  ]);
  const saved = async () =>
    (
      await db
        .from('items')
        .select('list_price, floor_price, replacement_cost')
        .eq('id', id)
        .single()
    ).data;

  await signInWithCode(page, email);
  await page.getByRole('button', { name: /Camp stove/ }).click();
  const again = page.getByLabel('What it would cost to buy it again, new', { exact: true });
  const asking = page.getByLabel('What you would ask for it', { exact: true });
  const lowest = page.getByLabel('The least you would take', { exact: true });
  await expect(part(page, 'Buy it new', '\\$129')).toBeVisible();
  // Ours, until they type their own.
  await expect(part(page, 'Ask for it', '\\$30')).toBeVisible();
  await openPart(page, 'Ask for it');
  await expect(asking).toHaveValue('');
  await expect(asking).toHaveAttribute('placeholder', '30');
  await openPart(page, 'Lowest');
  await expect(lowest).toHaveAttribute('placeholder', '24');
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  await openPart(page, 'Buy it new');
  await again.fill('140');
  await openPart(page, 'Ask for it');
  await asking.fill('35');
  await openPart(page, 'Lowest');
  await lowest.fill('20');
  await expect
    .poll(saved)
    .toEqual({ list_price: 3500, floor_price: 2000, replacement_cost: 14000 });

  await lowest.fill('');
  await openPart(page, 'Buy it new');
  await again.fill('');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(part(page, 'Buy it new', 'Add')).toBeVisible();
  await expect.poll(saved).toEqual({ list_price: 3500, floor_price: null, replacement_cost: null });
});
