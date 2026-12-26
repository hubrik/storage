import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createStorageClient } from '@storage/api';
import { dateIn, wallTimeToIso } from '@storage/core';
import { signIn } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string };
const REGION_ID = '10000000-0000-4000-a000-000000000001';
const ATLANTIC = 'America/Halifax';

test('a second site in another time zone gets its own collection times', async ({ page }) => {
  const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const id = randomUUID();
  const name = `Yarmouth unit ${Date.now().toString(36)}`;
  const made = await svc
    .from('locations')
    .insert({ id, parent_id: REGION_ID, kind: 'site', name, city: 'Yarmouth' });
  expect(made.error).toBeNull();
  try {
    // Not offered until it is set up.
    await signIn(page, 'admin@storage.test', '/admin/collection');
    await expect(page.getByRole('heading', { name: 'Collection' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Yarmouth' })).toHaveCount(0);

    await page.goto('/admin/locations');
    await page.getByText(`Edit ${name}`).click();
    const form = page.locator('details[open]');
    await form.getByLabel('Tuesday').check();
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(form.getByText('Pick a time zone before a pickup day.')).toBeVisible();
    await form.getByLabel('Time zone').selectOption(ATLANTIC);
    await form.getByLabel('Tuesday').check();
    await form.getByLabel('Saturday').check();
    await form.getByLabel('Price of a pickup ($)').fill('15');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(form.getByText('Saved.')).toBeVisible();
    const days = async () =>
      (await svc.from('locations').select('pickup_weekdays').eq('id', id).single()).data
        ?.pickup_weekdays;
    expect(await days()).toEqual([2, 6]);

    // The saved days are ticked, and can all be taken off again.
    await page.reload();
    await page.getByText(`Edit ${name}`).click();
    await expect(form.getByRole('checkbox', { checked: true })).toHaveCount(2);
    await form.getByLabel('Tuesday').uncheck();
    await form.getByLabel('Saturday').uncheck();
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(form.getByText('Saved.')).toBeVisible();
    expect(await days()).toEqual([]);

    // Its times are typed and shown on its own clock.
    await page.goto('/admin/collection');
    await page.getByRole('link', { name: 'Yarmouth' }).click();
    await expect(page.getByText('No collection times set.')).toBeVisible();
    const day = dateIn(ATLANTIC, new Date(Date.now() + 2 * 86_400_000));
    await page.getByLabel('Day', { exact: true }).fill(day);
    await page.getByLabel('From', { exact: true }).fill('09:00');
    await page.getByLabel('To', { exact: true }).fill('11:00');
    await page.getByRole('button', { name: 'Add collection time' }).click();
    await expect(page.getByText('Added.')).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: '0 of 6 booked' })).toContainText(
      '9:00',
    );
    const { data } = await svc.from('collection_windows').select('starts_at').eq('site_id', id);
    expect(data?.map((w) => new Date(w.starts_at).toISOString())).toEqual([
      wallTimeToIso(ATLANTIC, day, '09:00'),
    ]);

    await page.getByRole('link', { name: 'Pick list for this day' }).click();
    await expect(page.getByText(`${name} · 0 booked`)).toBeVisible();
  } finally {
    await svc.from('collection_windows').delete().eq('site_id', id);
    await svc.from('locations').delete().eq('id', id);
  }
});
