// What someone's things are worth on Money, and the list of them for an insurance claim.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addMyPhoto, addOwnPlace, addOwnThings, createStorageClient } from '@storage/api';
import { PDFDocument } from 'pdf-lib';
import { signIn } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });
const FIRST_VISIT = { timeout: 20_000 };
/** One grey pixel. */
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z',
  'base64',
);

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
}

async function download(page: Page, button: string) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: button }).click(),
  ]);
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

test('the value of things shows on Money, and the list for the insurer downloads', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const email = `ines-${Date.now()}@storage.test`;
  const made = await client(status.SECRET_KEY).auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Ines Porch' },
  });
  expect(made.error).toBeNull();
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });

  await signIn(page, email, '/money');
  const worth = page.getByRole('region', { name: 'What your things are worth' });
  await expect(worth.getByText('Add your things, and their value shows here.')).toBeVisible(
    FIRST_VISIT,
  );

  const [home, place] = [randomUUID(), randomUUID()];
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnPlace(db, { id: place, kind: 'locker', name: 'Living room', parentId: home });
  const guitar = randomUUID();
  await addOwnThings(db, place, [
    { id: guitar, title: 'Guitar', size: 'medium', estimate: 40000, replacement: 120000 },
    { id: randomUUID(), title: 'Photo album', size: 'small' },
  ]);
  await addMyPhoto(db, guitar, randomUUID(), new Uint8Array(JPEG).buffer);

  // What an insurer asks, on the page of the thing.
  await page.goto(`/stuff/${guitar}`);
  await page.getByRole('button', { name: 'Change the details' }).click(FIRST_VISIT);
  await page.getByLabel('Serial number').fill('US12345');
  await page.getByLabel('When you bought it').fill('last year');
  await expect(page.getByText('Type a year, or a date such as June 14, 2021.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
  await page.getByLabel('When you bought it').fill('June 2021');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('US12345')).toBeVisible();
  await expect(page.getByText('June 2021')).toBeVisible();
  const bill = await PDFDocument.create();
  bill.addPage().drawText('Guitar, $1,100');
  const receipts = page.getByRole('region', { name: 'Receipts' });
  const pick = receipts.getByLabel('A receipt', { exact: true });
  await pick.setInputFiles({
    name: 'a.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('no'),
  });
  await expect(receipts.getByText(/We could not read that PDF/)).toBeVisible(FIRST_VISIT);
  await pick.setInputFiles({
    name: 'bill.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await bill.save()),
  });
  await expect(receipts.getByRole('link', { name: 'Receipt 1 (PDF)' })).toBeVisible();
  for (const n of [2, 3]) {
    await pick.setInputFiles({ name: 'r.jpg', mimeType: 'image/jpeg', buffer: JPEG });
    await expect(receipts.getByRole('link', { name: `Receipt ${n}` })).toBeVisible();
  }
  await receipts.getByRole('button', { name: 'Remove receipt 3' }).click();
  await expectAccessible(page);
  await receipts.getByRole('button', { name: 'Yes, remove it' }).click();
  await expect(receipts.getByRole('link')).toHaveCount(2);

  await page.goto('/money');
  await expect(worth.getByText('$1,200')).toBeVisible();
  await expect(worth.getByText('$400')).toBeVisible();
  await expect(worth.getByText(/1 thing has none yet/)).toHaveCount(2);
  await expectAccessible(page);

  await worth.getByRole('link', { name: 'Inventory for insurance' }).click();
  await expect(page.getByRole('heading', { name: '2 things' })).toBeVisible(FIRST_VISIT);
  await expectAccessible(page);

  const pdf = await download(page, 'Download PDF with photos and receipts');
  expect(pdf.name).toMatch(/^stor-ist-inventory-\d{4}-\d\d-\d\d\.pdf$/);
  expect((await PDFDocument.load(pdf.bytes)).getPageCount()).toBe(3);
  // With the photo in it.
  expect(pdf.bytes.includes('/DCTDecode')).toBe(true);
  await expect(page.getByText('Your list is ready.', { exact: true })).toBeVisible();

  const csv = (await download(page, 'Download spreadsheet')).bytes.toString('utf8');
  expect(csv).toContain('Guitar,,,US12345,June 2021,2,');
  expect(csv).toContain('Home › Living room');
  expect(csv).toContain(',1200.00,400.00');

  // None of it is with us.
  await page.getByRole('button', { name: 'With STOR.IST' }).click();
  await expect(page.getByRole('heading', { name: '0 things' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Download PDF with photos and receipts' }),
  ).toBeDisabled();
});
