import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const MAILPIT = 'http://127.0.0.1:55324';
const DRIVER = 'driver@storage.test';
const DRIVER_ID = '00000000-0000-4000-a000-000000000003';
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const newCode = () =>
  Array.from({ length: 8 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; PUBLISHABLE_KEY: string; SECRET_KEY: string };
const admin = () =>
  createClient(status.API_URL, status.SECRET_KEY, { auth: { persistSession: false } });

async function latestCode(email: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const list = (await (await fetch(`${MAILPIT}/api/v1/messages`)).json()) as {
      messages: { ID: string; To: { Address: string }[] }[];
    };
    const msg = list.messages.find((m) => m.To.some((t) => t.Address === email));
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

async function signIn(page: Page, email: string) {
  await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' });
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await page.getByLabel('6-digit code').fill(await latestCode(email));
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** A pickup of two things for a new customer, today, given to the driver. */
async function todaysPickup() {
  const svc = admin();
  const name = `Door ${Date.now().toString(36)}`;
  const email = `${name.replace(' ', '-').toLowerCase()}@storage.test`;
  const { error: userError } = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: name },
  });
  if (userError) throw userError;
  const customer = createClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false },
  });
  await customer.auth.signInWithPassword({ email, password: 'password123' });
  const { data: days } = await customer.rpc('pickup_dates', { p_count: 1 });
  const pickupId = randomUUID();
  const things = [
    { id: randomUUID(), title: 'Snowshoes', size: 'medium' },
    { id: randomUUID(), title: 'Camp chairs', size: 'large' },
  ];
  const { error } = await customer.rpc('book_pickup', {
    p_pickup_id: pickupId,
    p_date: (days as string[])[0],
    p_address: '401 Victoria St, Nelson',
    p_items: things,
    p_notes: '',
  });
  if (error) throw error;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Vancouver' });
  await svc.from('pickups').update({ pickup_date: today, driver_id: DRIVER_ID }).eq('id', pickupId);
  const codes = [newCode(), newCode()];
  await svc.from('labels').insert(codes.map((code) => ({ code })));
  return { pickupId, things, codes, name };
}

test('the driver labels, photographs and signs off a pickup at the door', async ({ page }) => {
  const { pickupId, things, codes, name } = await todaysPickup();
  await signIn(page, DRIVER);
  await page.getByRole('button', { name: "Today's pickups" }).click();
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await expect(page.getByText('0 OF 2 SCANNED', { exact: true })).toBeVisible();

  for (const [i, thing] of things.entries()) {
    await page.getByRole('button', { name: `${thing.title}, label and scan` }).click();
    await page.getByRole('button', { name: 'Type the code instead' }).click();
    await page.getByLabel('Label code').fill(codes[i]!);
    await page.getByRole('button', { name: 'Use this code' }).click();
    await page.getByRole('button', { name: 'Take photo' }).click();
    await expect(page.getByText(`${i + 1} OF 2 SCANNED`, { exact: true })).toBeVisible();
  }

  await page.getByRole('button', { name: 'Customer sign-off: 2 things' }).click();
  await page.getByLabel('Your name').fill('Jordan');
  await page.getByRole('button', { name: 'I confirm 2 things' }).click();
  await expect(page.getByRole('heading', { name: "Today's pickups" })).toBeVisible();

  const svc = admin();
  await expect
    .poll(
      async () =>
        (await svc.from('pickups').select('status').eq('id', pickupId).single()).data?.status,
      { timeout: 30_000 },
    )
    .toBe('collected');
  const { data: items } = await svc
    .from('items')
    .select('status')
    .in(
      'id',
      things.map((t) => t.id),
    );
  expect(items?.map((i) => i.status)).toEqual(['in_transit', 'in_transit']);
  const { count } = await svc
    .from('item_photos')
    .select('id', { count: 'exact', head: true })
    .in(
      'item_id',
      things.map((t) => t.id),
    )
    .eq('kind', 'door_verification');
  expect(count).toBe(2);
});
