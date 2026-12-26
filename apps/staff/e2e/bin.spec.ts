// Scanning a bin lists what is in it: open a thing, move it, take it out, add more.
import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const SITE_ID = '10000000-0000-4000-a000-000000000002';
const JORDAN = '00000000-0000-4000-a000-000000000012';
const STAFF = 'staff@storage.test';
const MAILPIT = 'http://127.0.0.1:55324';
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const newCode = () =>
  Array.from({ length: 8 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; PUBLISHABLE_KEY: string; SECRET_KEY: string };
const svc = createClient(status.API_URL, status.SECRET_KEY, { auth: { persistSession: false } });

async function signIn(page: Page) {
  // Every code is typed here, so the fake camera's labels must not be scanned in between.
  await page.addInitScript(() => {
    Object.assign(globalThis, {
      BarcodeDetector: class {
        detect() {
          return Promise.resolve([]);
        }
      },
    });
  });
  await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' });
  await page.goto('/');
  await page.getByLabel('Email').fill(STAFF);
  await page.getByRole('button', { name: 'Send me a code' }).click();
  let code: string | undefined;
  await expect(async () => {
    const list = (await (await fetch(`${MAILPIT}/api/v1/messages`)).json()) as {
      messages: { ID: string; To: { Address: string }[] }[];
    };
    const msg = list.messages.find((m) => m.To.some((t) => t.Address === STAFF));
    const body = (await (await fetch(`${MAILPIT}/api/v1/message/${msg!.ID}`)).json()) as {
      Text: string;
    };
    code = /\b(\d{6})\b/.exec(body.Text)?.[1];
    expect(code).toBeTruthy();
  }).toPass({ timeout: 20_000 });
  await page.getByLabel('6-digit code').fill(code!);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function typeCode(page: Page, code: string) {
  await page.getByRole('button', { name: 'Type the code instead' }).click();
  await page.getByLabel('Label code').fill(code);
  await page.getByRole('button', { name: 'Use this code' }).click();
}

/** Two bins of Jordan's, the first with three things in it. */
async function twoBins() {
  const run = Date.now().toString(36);
  const bins = [1, 2].map((n) => ({ id: randomUUID(), name: `T-${run}-${n}`, code: newCode() }));
  const made = await svc
    .from('locations')
    .insert(bins.map(({ id, name }) => ({ id, name, kind: 'bin', parent_id: SITE_ID })));
  if (made.error) throw made.error;
  const labels = await svc.from('labels').insert(
    bins.map((b) => ({
      code: b.code,
      target_type: 'bin',
      target_id: b.id,
      assigned_at: new Date().toISOString(),
    })),
  );
  if (labels.error) throw labels.error;
  const staff = createClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false },
  });
  await staff.auth.signInWithPassword({ email: STAFF, password: 'password123' });
  const things = ['Rope', 'Cam', 'Tent'].map((title) => ({ id: randomUUID(), title }));
  for (const thing of things) {
    const { error } = await staff.rpc('intake_item', {
      p_item_id: thing.id,
      p_container_code: bins[0]!.code,
      p_owner_id: JORDAN,
      p_size: 'small',
      p_title: thing.title,
    });
    if (error) throw error;
  }
  return { bins, things };
}

test('scanning a bin lists its things, to open, move, take out and add to', async ({ page }) => {
  const { bins, things } = await twoBins();
  const [first, second] = [bins[0]!, bins[1]!];
  const item = async (i: number) =>
    (
      await svc
        .from('items')
        .select('status, location_id, removed_at')
        .eq('id', things[i]!.id)
        .single()
    ).data!;
  await signIn(page);
  await page.getByRole('button', { name: 'Look up a label' }).click();
  await typeCode(page, first.code);
  await expect(page.getByText('3 things in it')).toBeVisible();
  await expect(page.getByText('Rented by Jordan Customer')).toBeVisible();

  // What it looks like and how big it is, for the next person who looks for it.
  await page.getByRole('button', { name: 'Add the size' }).click();
  await page.getByLabel('Width').fill('27');
  await page.getByLabel('Depth').fill('17');
  await page.getByLabel('Height').fill('12');
  await page.getByRole('button', { name: 'Save the size' }).click();
  await expect(page.getByText('Size: 27 × 17 × 12 in')).toBeVisible();
  await page.getByRole('button', { name: 'Add a photo' }).click();
  await page.getByRole('button', { name: 'Take the photo', exact: true }).click();
  await expect(page.getByRole('img', { name: `Photo of ${first.name}` })).toBeVisible({
    timeout: 20_000,
  });
  const kept = await svc.from('locations').select('*').eq('id', first.id).single();
  expect(kept.data).toMatchObject({ size_width: 27, size_depth: 17, size_height: 12 });
  expect(kept.data!.photo_path).toContain(first.id);

  // Move one to the other bin. Its own bin is refused.
  await page.getByRole('button', { name: 'Rope', exact: true }).click();
  await expect(page.getByText(/^Belongs to Jordan/)).toBeVisible();
  await page.getByRole('button', { name: 'Move it' }).click();
  await typeCode(page, first.code);
  await expect(page.getByText('That is the bin it is in already.')).toBeVisible();
  await typeCode(page, second.code);
  await expect(page.getByText('2 things in it')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rope', exact: true })).toBeHidden();
  expect((await item(0)).location_id).toBe(second.id);

  // One goes home. Nothing changes before the yes.
  await page.getByRole('button', { name: 'Cam', exact: true }).click();
  await page.getByRole('button', { name: 'Take it out of storage' }).click();
  await page.getByRole('button', { name: 'Home with its owner' }).click();
  await expect(page.getByText(/^Is Cam going home with Jordan/)).toBeVisible();
  expect((await item(1)).status).toBe('stored');
  await page.getByRole('button', { name: 'Yes, they have it' }).click();
  await expect(page.getByText('1 thing in it')).toBeVisible();
  expect(await item(1)).toMatchObject({ status: 'returned', location_id: null, removed_at: null });

  // Add one: no shelf to scan, and back to the list with it on.
  await page.getByRole('button', { name: 'Add things' }).click();
  await page.getByRole('button', { name: 'One at a time instead' }).click();
  await page.getByRole('button', { name: 'Take photo', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Retake photo' })).toBeVisible();
  await page.getByRole('radio', { name: 'Small' }).click();
  await page.getByLabel('What is it? (optional)').fill('Headlamp');
  await page.getByRole('button', { name: 'Add item' }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Headlamp', exact: true })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText('2 things in it')).toBeVisible();

  // The last two were a mistake. An empty bin asks whose things go in it.
  for (const title of ['Tent', 'Headlamp']) {
    await page.getByRole('button', { name: title, exact: true }).click();
    await page.getByRole('button', { name: 'Take it out of storage' }).click();
    await page.getByRole('button', { name: 'Nowhere: it was listed by mistake' }).click();
    await page.getByRole('button', { name: 'Take it off the list' }).click();
    await expect(page.getByRole('button', { name: title, exact: true })).toBeHidden();
  }
  await expect(page.getByText('Nothing in it')).toBeVisible();
  await expect(page.getByText(/^Rented by/)).toBeHidden();
  expect((await item(2)).removed_at).not.toBeNull();
  await page.getByRole('button', { name: 'Add things' }).click();
  await page.getByLabel('Name, email or phone').fill('jordan');
  await page.getByText('Jordan Customer', { exact: true }).click();
  await expect(page.getByText(`Bin ${first.name} · 0 added`)).toBeVisible();
});

test('a thing without its own label gets one when it moves to a spot', async ({ page }) => {
  const { bins, things } = await twoBins();
  const spot = { id: randomUUID(), name: `S-${Date.now().toString(36)}`, code: newCode() };
  const fresh = newCode();
  const made = await svc
    .from('locations')
    .insert({ id: spot.id, name: spot.name, kind: 'spot', parent_id: SITE_ID });
  if (made.error) throw made.error;
  const labels = await svc.from('labels').insert([
    {
      code: spot.code,
      target_type: 'spot',
      target_id: spot.id,
      assigned_at: new Date().toISOString(),
    },
    { code: fresh },
  ]);
  if (labels.error) throw labels.error;
  await signIn(page);
  await page.getByRole('button', { name: 'Look up a label' }).click();
  await typeCode(page, bins[0]!.code);
  await page.getByRole('button', { name: 'Tent', exact: true }).click();
  await page.getByRole('button', { name: 'Move it' }).click();
  await typeCode(page, spot.code);
  await expect(page.getByText(`On spot ${spot.name} it needs its own label`)).toBeVisible();
  // A label that is on something else is refused, and nothing has moved.
  await typeCode(page, bins[1]!.code);
  await expect(page.getByText(/already in use/)).toBeVisible();
  await typeCode(page, fresh);
  await expect(page.getByText('2 things in it')).toBeVisible();
  const { data } = await svc
    .from('items')
    .select('location_id, label:labels!items_label_id_fkey(code)')
    .eq('id', things[2]!.id)
    .single();
  expect(data).toMatchObject({ location_id: spot.id, label: { code: fresh } });
});
