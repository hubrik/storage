import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createStorageClient } from '@storage/api';
import { axe, openApp, smallTargets } from './helpers';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string };

test('with pickups in two cities, the place is chosen first and sets the days', async ({
  page,
}) => {
  const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const id = randomUUID();
  const made = await svc.from('locations').insert({
    id,
    parent_id: '10000000-0000-4000-a000-000000000001',
    kind: 'site',
    name: 'Yarmouth unit',
    city: 'Yarmouth',
    timezone: 'America/Halifax',
    pickup_weekdays: [2, 4],
    pickup_notice_days: 1,
  });
  expect(made.error).toBeNull();
  try {
    await openApp(page);
    await page.getByRole('tab', { name: 'Transfer' }).click();
    await page.getByRole('button', { name: /^Pick up/ }).click();
    await expect(page.getByText('Where are you?')).toBeVisible();
    await expect(page.getByText('Pick a place first.')).toBeVisible();
    await page.getByRole('radio', { name: 'Yarmouth' }).click();
    await expect(page.getByRole('radio', { name: /^Tuesday/ })).toHaveCount(4);
    await expect(page.getByRole('radio', { name: /^Thursday/ })).toHaveCount(4);
    expect(await axe(page)).toEqual([]);
    expect(await smallTargets(page)).toEqual([]);
    await page.getByRole('radio', { name: 'Nelson' }).click();
    await expect(page.getByRole('radio', { name: /^Saturday/ })).toHaveCount(4);
    await expect(page.getByRole('radio', { name: /^Tuesday/ })).toHaveCount(0);
  } finally {
    await svc.from('locations').delete().eq('id', id);
  }
});
