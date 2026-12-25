import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { execSync } from 'node:child_process';

const MAILPIT = 'http://127.0.0.1:55324';
const EMAIL = 'staff@storage.test';

async function latestCode(): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const list = (await (await fetch(`${MAILPIT}/api/v1/messages`)).json()) as {
      messages: { ID: string; To: { Address: string }[] }[];
    };
    const msg = list.messages.find((m) => m.To.some((t) => t.Address === EMAIL));
    if (msg) {
      const body = (await (await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`)).json()) as {
        Text: string;
      };
      const code = /\b(\d{6})\b/.exec(body.Text)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('No sign-in code arrived');
}

async function signIn(page: Page) {
  await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' });
  await page.goto('/');
  await page.getByLabel('Email').fill(EMAIL);
  // One code a second for each address: the test before this one may have asked for one just now.
  await expect(async () => {
    const code = page.getByLabel('6-digit code');
    if (!(await code.isVisible()))
      await page.getByRole('button', { name: 'Send me a code' }).click({ timeout: 1_000 });
    await expect(code).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await page.getByLabel('6-digit code').fill(await latestCode());
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Start intake' })).toBeVisible({ timeout: 20_000 });
}

async function addItem(page: Page, title: string, n: number) {
  await page.getByRole('button', { name: 'Take photo', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Retake photo' })).toBeVisible();
  await page.getByRole('radio', { name: 'Small' }).click();
  await page.getByLabel('What is it? (optional)').fill(title);
  await page.getByRole('button', { name: 'Add item' }).click();
  await expect(page.getByText(`${n} in it`)).toBeVisible();
}

function admin() {
  const status = JSON.parse(
    execSync('pnpm exec supabase status -o json', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }),
  ) as { API_URL: string; SECRET_KEY: string };
  return createClient(status.API_URL, status.SECRET_KEY, { auth: { persistSession: false } });
}

test('intake with no signal syncs once the signal returns, with no duplicates', async ({
  page,
  context,
}) => {
  const run = Date.now().toString(36);
  await signIn(page);
  // Chrome on Linux has no QR reader of its own, so the web build downloads one on the first scan.
  // Scan once with signal first; the phone apps read codes natively and need no download.
  await page.getByRole('button', { name: 'Look up a label' }).click();
  await expect(page.getByText(/^(Bin B-02|Shelf C1)$/)).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Start intake' }).click();
  await page.getByLabel('Name, email or phone').fill('jordan');
  await page.getByText('Jordan Customer').click();

  await context.setOffline(true);
  await expect(page.getByText(/Is it a bin, a shelf or a floor spot/)).toBeVisible({
    timeout: 20_000,
  });
  await page.getByRole('button', { name: 'A bin' }).click();
  for (let i = 1; i <= 3; i++) await addItem(page, `E2E ${run} ${i}`, i);
  await page.getByRole('button', { name: /: scan shelf/ }).click();
  await expect(page.getByText(/· 1 done/)).toBeVisible({ timeout: 20_000 });
  // 3 items, 3 photos and the shelf move wait on the phone.
  await expect(page.getByText(/7 (saved|waiting)/).last()).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText('All sent').last()).toBeVisible({ timeout: 60_000 });

  const db = admin();
  const { data: items } = await db.from('items').select('id, status').like('title', `E2E ${run}%`);
  expect(items).toHaveLength(3);
  expect(items!.every((i) => i.status === 'stored')).toBe(true);
  const ids = items!.map((i) => i.id);
  const photos = await db.from('item_photos').select('id').in('item_id', ids);
  expect(photos.data).toHaveLength(3);
  const fees = await db.from('ledger_entries').select('id').in('ref_id', ids).eq('type', 'intake');
  expect(fees.data).toHaveLength(3);
});

test('lookup shows what a bin label is', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Look up a label' }).click();
  await expect(page.getByText(/^(Bin B-02|Shelf C1)$/)).toBeVisible({ timeout: 20_000 });
});
