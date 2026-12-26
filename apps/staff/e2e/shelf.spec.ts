// Things too big for a bin stand straight on a shelf, each with its own label.
import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { AnthropicStandIn } from '../../../packages/api/integration/anthropic-stand-in';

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

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

/** A new shelf and bin, both with a label, and labels that are on nothing yet. */
async function places(blanks: number) {
  const run = Date.now().toString(36);
  const made = (['shelf', 'bin'] as const).map((kind) => ({
    id: randomUUID(),
    kind,
    name: `H-${kind}-${run}`,
    code: newCode(),
  }));
  const { data: locker } = await svc.from('locations').select('id').eq('name', 'Locker B').single();
  const locations = await svc
    .from('locations')
    .insert(made.map(({ id, kind, name }) => ({ id, kind, name, parent_id: locker!.id })));
  if (locations.error) throw locations.error;
  const fresh = Array.from({ length: blanks }, newCode);
  const bound = await svc.from('labels').insert(
    made.map((p) => ({
      code: p.code,
      target_type: p.kind,
      target_id: p.id,
      assigned_at: new Date().toISOString(),
    })),
  );
  if (bound.error) throw bound.error;
  const blank = await svc.from('labels').insert(fresh.map((code) => ({ code })));
  if (blank.error) throw blank.error;
  return { shelf: made[0]!, bin: made[1]!, fresh };
}

/** What stands on a shelf: each thing's label and size, and what its owner pays rent for. */
async function onShelf(shelfId: string) {
  const { data, error } = await svc
    .from('items')
    .select(
      'title, size_category, label:labels!items_label_id_fkey(code), rentals(kind, customer_id, ended_at)',
    )
    .eq('location_id', shelfId)
    .order('title');
  if (error) throw error;
  return data;
}

const rent = { kind: 'shelf', customer_id: JORDAN, ended_at: null };

test('things from photos go straight on a shelf, each with its own label', async ({ page }) => {
  const { shelf, fresh } = await places(2);
  const button = (name: string | RegExp) => page.getByRole('button', { name });
  const thing = (name: string) => ({
    name,
    brand: null,
    model: null,
    maybe_brand: null,
    maybe_model: null,
    category: null,
    kind: null,
    size: 'oversized',
    price: 25,
    sure: true,
    booking_line: null,
    box: { left: 0, top: 0, right: 500, bottom: 500 },
  });
  const claude = new AnthropicStandIn();
  await claude.start();
  claude.queue.push({ things: [thing('Amplifier')] });
  claude.answer = { things: [thing('Suitcase')] };
  try {
    await svc.from('settings').update({ pickup_photo_lists: true }).eq('id', true);
    await signIn(page);
    await button('Add things from photos').click();
    await button('Snap').click();
    await expect(page.getByText('1 thing snapped')).toBeVisible();
    await expect.poll(() => claude.asked.length).toBe(1);
    await button('Snap').click();
    await expect(page.getByText('2 things snapped')).toBeVisible();
    await button('Check the list').click();
    await expect(page.getByLabel('Name').nth(1)).toHaveValue('Suitcase');
    await button('Choose where 2 things go').click();
    await typeCode(page, shelf.code);
    await expect(
      page.getByText(`Customers share shelf ${shelf.name}. Whose things are these?`),
    ).toBeVisible();
    await page.getByLabel('Name, email or phone').fill('jordan');
    await button(/^Jordan Customer/).click();
    await shot(page, 'staff-confirm');
    await button(`Add 2 things to shelf ${shelf.name}`).click();

    await expect(page.getByText('Label Amplifier')).toBeVisible();
    await shot(page, 'staff-label');
    // The shelf's own label is not a label for the thing.
    await typeCode(page, shelf.code);
    await expect(page.getByText('That label is in use. Stick on a new one.')).toBeVisible();
    await typeCode(page, fresh[0]!);
    await expect(page.getByText('Label Suitcase')).toBeVisible();
    // Nor is the one that was just used.
    await typeCode(page, fresh[0]!);
    await expect(page.getByText('That label is in use. Stick on a new one.')).toBeVisible();
    await typeCode(page, fresh[1]!);
    await expect(page.getByText(`2 things added to shelf ${shelf.name}.`)).toBeVisible();
    await expect
      .poll(() => onShelf(shelf.id), { timeout: 30_000 })
      .toEqual([
        {
          title: 'Amplifier',
          size_category: 'oversized',
          label: { code: fresh[0] },
          rentals: [rent],
        },
        {
          title: 'Suitcase',
          size_category: 'oversized',
          label: { code: fresh[1] },
          rentals: [rent],
        },
      ]);
  } finally {
    await svc.from('settings').update({ pickup_photo_lists: false }).eq('id', true);
    await claude.stop();
  }
});

test('a shelf lists the things on it, takes more, and a thing moves off it', async ({ page }) => {
  const { shelf, bin, fresh } = await places(2);
  const staff = createClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false },
  });
  await staff.auth.signInWithPassword({ email: STAFF, password: 'password123' });
  const { error } = await staff.rpc('intake_item', {
    p_item_id: randomUUID(),
    p_container_code: bin.code,
    p_owner_id: JORDAN,
    p_size: 'large',
    p_title: 'Trunk',
  });
  if (error) throw error;
  await signIn(page);

  // Add one while looking at the shelf.
  await page.getByRole('button', { name: 'Look up a label' }).click();
  await typeCode(page, shelf.code);
  await expect(page.getByText('No things on the shelf itself')).toBeVisible();
  await page.getByRole('button', { name: 'Add things' }).click();
  await page.getByLabel('Name, email or phone').fill('jordan');
  await page.getByText('Jordan Customer', { exact: true }).click();
  await page.getByRole('button', { name: 'Take photo', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Retake photo' })).toBeVisible();
  await page.getByRole('radio', { name: 'Large' }).click();
  await page.getByLabel('What is it? (optional)').fill('Speaker');
  await page.getByRole('button', { name: 'Add item' }).click();
  await typeCode(page, fresh[0]!);
  await expect(page.getByText(`Shelf ${shelf.name} · 1 added`)).toBeVisible();
  await expect
    .poll(() => onShelf(shelf.id), { timeout: 30_000 })
    .toEqual([
      { title: 'Speaker', size_category: 'large', label: { code: fresh[0] }, rentals: [rent] },
    ]);

  // Move one out of a bin onto the shelf.
  await page.goto('/');
  await page.getByRole('button', { name: 'Look up a label' }).click();
  await typeCode(page, bin.code);
  await page.getByRole('button', { name: 'Trunk', exact: true }).click();
  await page.getByRole('button', { name: 'Move it' }).click();
  await typeCode(page, shelf.code);
  await expect(page.getByText(`On shelf ${shelf.name} it needs its own label`)).toBeVisible();
  await typeCode(page, fresh[1]!);
  await expect.poll(async () => (await onShelf(shelf.id)).length).toBe(2);

  await page.goto('/');
  await page.getByRole('button', { name: 'Look up a label' }).click();
  await typeCode(page, shelf.code);
  await expect(page.getByText('2 things on the shelf itself')).toBeVisible();
  await shot(page, 'staff-shelf');

  // Back in the bin, its own rent ends.
  await page.getByRole('button', { name: 'Trunk', exact: true }).click();
  await expect(page.getByText(`On shelf ${shelf.name}`)).toBeVisible();
  await page.getByRole('button', { name: 'Move it' }).click();
  await typeCode(page, bin.code);
  await expect(page.getByText('1 thing on the shelf itself')).toBeVisible();
  const { data } = await svc
    .from('rentals')
    .select('kind, ended_at, items!inner(title, location_id)')
    .eq('items.location_id', bin.id)
    .is('ended_at', null);
  expect(data).toEqual([]);
});
