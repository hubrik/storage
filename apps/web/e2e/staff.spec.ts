import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { createStorageClient } from '@storage/api';
import { addDays, dateIn, formatDay, OFFICE_TZ } from '@storage/core';
import { STAFF_STATE, signIn } from './auth';
import { pickPlace } from './pick-place';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string };

test('an admin adds someone, sets their pay, corrects hours, records pay and removes them', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const stamp = Date.now().toString(36);
  const name = `Robin ${stamp}`;
  await signIn(page, 'admin@storage.test', '/admin/staff');
  await expect(page.getByRole('heading', { name: 'Staff', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sam Staff' })).toBeVisible();

  // A customer's email is refused, and what was typed stays. With several sites none is picked yet.
  await pickPlace(page, page, 'Usual site', 'Nelson unit');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Work email').fill('maya@storage.test');
  await page.getByRole('button', { name: 'Add to the team' }).click();
  await expect(page.getByText('That email belongs to a customer.', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue(name);
  await page.getByLabel('Work email').fill(`robin-${stamp}@storage.test`);
  await page.getByLabel('Role').selectOption('driver');
  await pickPlace(page, page, 'Usual site', 'Pick a site');
  await page.getByRole('button', { name: 'Add to the team' }).click();
  await expect(page.getByText('Pick the site they work at')).toBeVisible();
  await pickPlace(page, page, 'Usual site', 'Nelson unit');
  await page.getByRole('button', { name: 'Add to the team' }).click();
  await expect(page.getByText(`${name} is on the team and can sign in now.`)).toBeVisible({
    timeout: 20_000,
  });

  // They started before the pay period that is over.
  const today = dateIn(OFFICE_TZ);
  const lastPeriodDay = addDays(
    today,
    -(Number(today.slice(8)) > 15 ? Number(today.slice(8)) - 15 : Number(today.slice(8))),
  );
  const job = page.getByRole('region', { name: 'Job' });
  await job.getByLabel('Started on').fill(addDays(today, -60));
  await job.getByRole('button', { name: 'Save job' }).click();
  await expect(job.getByText('Saved.')).toBeVisible();
  // The usual site is always one of theirs, and someone who works at none cannot do anything.
  await expect(job.getByRole('checkbox', { name: 'Nelson unit' })).toBeChecked();
  await pickPlace(page, job, 'Usual site', 'No usual site');
  await job.getByRole('checkbox', { name: 'Nelson unit' }).uncheck();
  await job.getByRole('button', { name: 'Save job' }).click();
  await expect(job.getByText('Pick at least one site.', { exact: false })).toBeVisible();
  await job.getByRole('checkbox', { name: 'Nelson unit' }).check();
  await job.getByRole('button', { name: 'Save job' }).click();
  await expect(job.getByText('Saved.')).toBeVisible();
  const rate = page.getByRole('region', { name: 'Pay rate' });
  await rate.getByLabel('Dollars per hour').fill('abc');
  await rate.getByRole('button', { name: 'Save pay rate' }).click();
  await expect(rate.getByText('Type amounts like 22 or 22.50.')).toBeVisible();
  await rate.getByLabel('Dollars per hour').fill('22.50');
  await rate.getByLabel('From').fill(addDays(today, -60));
  await rate.getByRole('button', { name: 'Save pay rate' }).click();
  await expect(
    rate.getByText(`From ${formatDay(addDays(today, -60))}: $22.50 an hour`, { exact: true }),
  ).toBeVisible();

  // A nine hour day in the period before, then its pay.
  await page.getByRole('link', { name: 'Earlier' }).click();
  const pay = page.getByRole('region', { name: 'Hours and pay' });
  await expect(pay.getByRole('link', { name: 'Later' })).toBeVisible();
  await pay.getByText('Add a shift').click();
  await pay.getByLabel('Day').fill(lastPeriodDay);
  await pay.getByLabel('From').fill('08:00');
  await pay.getByLabel('To', { exact: true }).fill('17:30');
  await pay.getByLabel('Break, in minutes').fill('30');
  await pay.getByRole('button', { name: 'Add shift' }).click();
  await expect(pay.getByText('Over 8 hours on', { exact: false })).toBeVisible();
  await expect(pay.getByText('$202.50').first()).toBeVisible();
  await pay.getByText('Add or take off an amount').click();
  await pay.getByLabel('Dollars').fill('11.25');
  await pay.getByLabel('What for').fill('Overtime');
  await pay.getByRole('button', { name: 'Record as paid' }).click();
  await expect(pay.getByText('Recorded as paid on', { exact: false })).toBeVisible();
  await expect(pay.getByText('$213.75')).toBeVisible();
  await expect(pay.getByText('Add a shift')).toHaveCount(0);

  // Leaving.
  await page.getByText(`Remove ${name}…`).click();
  await page.getByRole('button', { name: 'Yes, remove from the team' }).click();
  await expect(page.getByText('Left the team on', { exact: false })).toBeVisible();
  const { data } = await svc.from('profiles').select('role').eq('full_name', name).single();
  expect(data?.role).toBe('customer');
});

test('an admin changes their own name', async ({ page }) => {
  await signIn(page, 'admin@storage.test', '/admin');
  await page.getByRole('link', { name: 'Avery Admin' }).click();
  const details = page.getByRole('region', { name: 'Details' });
  await details.getByLabel('Name').fill('Avery Boss');
  await details.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByRole('complementary').getByText('Avery Boss')).toBeVisible();
  await expect(page.getByRole('button', { name: /remove/i })).toHaveCount(0);
  await details.getByLabel('Name').fill('Avery Admin');
  await details.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByRole('complementary').getByText('Avery Admin')).toBeVisible();
});

test('the access log says who opened a customer', async ({ page }) => {
  await signIn(page, 'admin@storage.test', '/admin/customers?q=maya@storage');
  await page.getByRole('link', { name: 'Maya', exact: false }).first().click();
  await page.getByRole('link', { name: 'Who opened this' }).click();
  await expect(page.getByRole('heading', { name: 'Access log' })).toBeVisible();
  const line = page.getByRole('row').filter({ hasText: 'Opened the details of' }).first();
  await expect(line).toContainText('Avery');
  await expect(line).toContainText('Maya');
  await page.getByRole('link', { name: 'Show everyone' }).click();
  await expect(page).toHaveURL(/\/admin\/access-log$/);
});

test.describe('as staff', () => {
  test.use({ storageState: STAFF_STATE });
  test('the team and their pay are for admins only', async ({ page }) => {
    await page.goto('/admin/staff');
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('link', { name: 'Inventory' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Staff', exact: true })).toHaveCount(0);
    await page.goto('/admin/access-log');
    await expect(page).toHaveURL(/\/admin$/);
  });
});
