/// <reference types="node" />
// Serial number, purchase date and receipts of a thing, and that they end up in the list for the insurer.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { addOwnPlace, addOwnThings, createStorageClient, getMyItem } from '@storage/api';
import { axe, closeThing, onTop, openPart, part, signInWithCode, smallTargets } from './helpers';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test.use({ storageState: { cookies: [], origins: [] } });

test('what an insurer asks is noted on a thing, and goes in the list', async ({ page }) => {
  const email = `ivy-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Ivy Proof' },
  });
  expect(made.error).toBeNull();
  await svc.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  const [home, id] = [randomUUID(), randomUUID()];
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnThings(db, home, [
    { id, title: 'Camera', size: 'small', estimate: 40000, replacement: 129900 },
  ]);

  await signInWithCode(page, email);
  await page.getByRole('button', { name: /Camera/ }).click();
  await openPart(page, 'Serial number');
  await page.getByLabel('Serial number', { exact: true }).fill('SN-0042');
  await openPart(page, 'Bought');
  const bought = page.getByLabel('When you bought it', { exact: true });
  await bought.fill('06/07/2021');
  await expect(page.getByText('Type a year, or a date such as June 14, 2021.')).toBeVisible();
  await bought.fill('june 14 2021');
  await expect
    .poll(async () => (await getMyItem(db, id)).insurance)
    .toEqual({ serial_number: 'SN-0042', bought_on: '2021-06-14' });

  await openPart(page, 'Receipts');
  await expect(part(page, 'Bought', 'June 14, 2021')).toBeVisible();
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add a picture of a receipt' }).click();
  await page.getByRole('button', { name: 'Choose from your photos' }).click();
  await (await choosing).setFiles({ name: 'r.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByRole('button', { name: 'Open receipt 1' })).toBeEnabled();
  await expect(part(page, 'Receipts', '1 receipt')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // Asked first.
  await page.getByRole('button', { name: 'Remove receipt 1' }).click();
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(page.getByRole('button', { name: 'Open receipt 1' })).toBeVisible();

  await closeThing(page);
  await onTop(page.getByRole('tab', { name: 'Money' }));
  await page.getByRole('button', { name: /^Inventory for insurance/ }).click();
  await expect(page.getByText(/With a receipt: 1 of 1\. With a serial number: 1\./)).toBeVisible();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download PDF with photos and receipts' }).click(),
  ]);
  expect((await readFile(await file.path())).includes('/DCTDecode')).toBe(true);
  await expect(page.getByText('Your list is ready.', { exact: true })).toBeVisible();

  // Gone, with its file.
  const [receipt] = (await getMyItem(db, id)).receipts;
  await page.goto(`/item/${id}`);
  await openPart(page, 'Receipts');
  await page.getByRole('button', { name: 'Remove receipt 1' }).click();
  await page.getByRole('button', { name: 'Yes, remove it' }).click();
  await expect(part(page, 'Receipts', 'Add')).toBeVisible();
  const left = await svc.storage.from('receipts').download(receipt?.storage_path ?? '');
  expect(left.data).toBeNull();
});
