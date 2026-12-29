// Photos first: snap a thing, choose another from the phone, check the names, then say where.
import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { execFileSync, execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { AnthropicStandIn } from '../../../packages/api/integration/anthropic-stand-in';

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
) as { API_URL: string; SECRET_KEY: string };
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
}

/** A new empty bin and floor spot, both with a label. */
async function places() {
  const run = Date.now().toString(36);
  const made = (['bin', 'spot'] as const).map((kind) => ({
    id: randomUUID(),
    kind,
    name: `P-${kind}-${run}`,
    code: newCode(),
  }));
  const locations = await svc
    .from('locations')
    .insert(made.map(({ id, kind, name }) => ({ id, kind, name, parent_id: SITE_ID })));
  if (locations.error) throw locations.error;
  const labels = await svc.from('labels').insert(
    made.map((p) => ({
      code: p.code,
      target_type: p.kind,
      target_id: p.id,
      assigned_at: new Date().toISOString(),
    })),
  );
  if (labels.error) throw labels.error;
  return { bin: made[0]!, spot: made[1]! };
}

const oneThing = (name: string, size = 'medium') => ({
  things: [
    {
      name,
      brand: null,
      model: null,
      maybe_brand: null,
      maybe_model: null,
      category: null,
      kind: null,
      size,
      price: 25,
      replacement: 60,
      sure: true,
      booking_line: null,
      box: { left: 0, top: 0, right: 500, bottom: 500 },
    },
  ],
});

test('photos first, taken or from the phone, then where they go', async ({ page }) => {
  const { bin, spot } = await places();
  const button = (name: string | RegExp) => page.getByRole('button', { name });
  const typeCode = async (code: string) => {
    await button('Type the code instead').click();
    await page.getByLabel('Label code').fill(code);
    await button('Use this code').click();
  };
  const claude = new AnthropicStandIn();
  await claude.start();
  claude.queue.push(oneThing('Blue helmet'));
  claude.answer = oneThing('Yellow kayak', 'oversized');
  try {
    await svc.from('settings').update({ pickup_photo_lists: true }).eq('id', true);
    await signIn(page);
    await button('Add things from photos').click();

    // Whose things come first, because their photos go to the AI only with that customer's yes.
    await button('I do not know yet').click();
    await expect(page.getByText('You type the names on the list.')).toBeVisible();
    await button('I know whose they are').click();
    await page.getByLabel('Name, email or phone').fill('jordan');
    await button(/^Jordan Customer/).click();
    await expect(page.getByText('For Jordan Customer.')).toBeVisible();

    // One with the camera, one from the phone's photos.
    await button('Snap').click();
    await expect(page.getByText('1 thing snapped')).toBeVisible();
    await expect.poll(() => claude.asked.length).toBe(1);
    const chooser = page.waitForEvent('filechooser');
    await button('Choose photos from this phone').click();
    await (
      await chooser
    ).setFiles({
      name: 'kayak.jpg',
      mimeType: 'image/jpeg',
      buffer: execFileSync(
        'ffmpeg',
        '-v error -f lavfi -i testsrc=size=1200x900 -frames:v 1 -f mjpeg -'.split(' '),
        { maxBuffer: 10_000_000 },
      ),
    });
    await expect(page.getByText('2 things snapped')).toBeVisible();

    // Leaving now would lose them.
    await button('Home').click();
    await expect(page.getByText('2 things not in storage yet.')).toBeVisible();
    await button('Go back').click();

    await button('Check the list').click();
    await expect(page.getByLabel('Name').nth(0)).toHaveValue('Blue helmet');
    await expect(page.getByLabel('Name').nth(1)).toHaveValue('Yellow kayak');
    await expect(page.getByText('so it goes on a shelf or a floor spot')).toBeVisible();
    await expect(page.getByText('Worth about $25 second-hand')).toHaveCount(2);
    expect(claude.asked).toHaveLength(2);
    // Another name is another thing, so its price goes.
    await page.getByLabel('Name').nth(1).fill('Old yellow kayak');
    await expect(page.getByText('Worth about $25 second-hand')).toHaveCount(1);
    await page.getByLabel('Name').nth(1).fill('Yellow kayak');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/1-check.png` });
    await button('Choose where 2 things go').click();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/2-where.png` });

    // An empty bin has no owner yet, so it becomes Jordan's.
    await typeCode(newCode());
    await expect(page.getByText('Not a STOR.IST label.')).toBeVisible();
    await typeCode(bin.code);
    await expect(page.getByText('For Jordan Customer.')).toBeVisible();
    await expect(page.getByText(/^1 thing is too big for a bin/)).toBeVisible();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/3-confirm.png` });
    await button(`Add 1 thing to bin ${bin.name}`).click();
    await expect(page.getByText(`1 thing added to bin ${bin.name}.`)).toBeVisible();

    // The big one is still on the list, and its place is picked by name.
    await expect(page.getByLabel('Name')).toHaveCount(1);
    await button('Choose where 1 thing goes').click();
    await button('Pick from a list').click();
    await page.getByLabel('Find a bin, shelf or spot').fill(spot.name);
    await button(new RegExp(`^Spot ${spot.name}`)).click();
    await button(`Add 1 thing to spot ${spot.name}`).click();
    await expect(page.getByText(`1 thing added to spot ${spot.name}.`)).toBeVisible();

    // While nobody knows whose a thing is, its photo stays here. The bin says it is Jordan's.
    await button('Things of someone else').click();
    await button('I do not know yet').click();
    await button('Snap').click();
    await expect(page.getByText('1 thing snapped')).toBeVisible();
    await button('Check the list').click();
    await expect(page.getByText(/^Type the names\./)).toBeVisible();
    expect(claude.asked).toHaveLength(2);
    await page.getByLabel('Name').fill('Red rope');
    await button('Choose where 1 thing goes').click();
    const stored = async (place: string) =>
      (
        await svc
          .from('items')
          .select('title, owner_id, status, estimated_value, replacement_cost, item_photos(kind)')
          .eq('location_id', place)
          .order('title')
      ).data;
    const thing = (title: string, estimated_value: number | null = 2500) => ({
      title,
      owner_id: JORDAN,
      status: 'stored',
      estimated_value,
      // From the same photo, so there is one when there is an estimate.
      replacement_cost: estimated_value && 6000,
      item_photos: [{ kind: 'intake' }],
    });
    await expect.poll(() => stored(bin.id), { timeout: 30_000 }).toEqual([thing('Blue helmet')]);
    await expect
      .poll(() => stored(spot.id), { timeout: 30_000 })
      .toEqual([thing('Yellow kayak', null)]);
    await typeCode(bin.code);
    await expect(page.getByText('For Jordan Customer.')).toBeVisible();
    await button(`Add 1 thing to bin ${bin.name}`).click();
    await expect
      .poll(() => stored(bin.id), { timeout: 30_000 })
      .toEqual([thing('Blue helmet'), thing('Red rope', null)]);

    // Maya's things do not go in Jordan's bin.
    await button('I know whose they are').click();
    await page.getByLabel('Name, email or phone').fill('maya');
    await button(/^Maya Customer/).click();
    claude.answer = oneThing('Tin mug');
    await button('Snap').click();
    await button('Check the list').click();
    await expect(page.getByLabel('Name')).toHaveValue('Tin mug');
    await button('Choose where 1 thing goes').click();
    await typeCode(bin.code);
    await expect(
      page.getByText(`Bin ${bin.name} is Jordan Customer’s. These things are Maya Customer’s.`),
    ).toBeVisible();
  } finally {
    await svc.from('settings').update({ pickup_photo_lists: false }).eq('id', true);
    await claude.stop();
  }
});

test('a blank label goes on a new bin while adding, and the photos stay', async ({ page }) => {
  const run = Date.now().toString(36);
  const bins = [1, 2].map((n) => ({ id: randomUUID(), name: `N-${run}-${n}`, code: newCode() }));
  const made = await svc
    .from('locations')
    .insert(bins.map(({ id, name }) => ({ id, name, kind: 'bin', parent_id: SITE_ID })));
  if (made.error) throw made.error;
  const blanks = await svc.from('labels').insert(bins.map(({ code }) => ({ code })));
  if (blanks.error) throw blanks.error;
  const [first, second] = [bins[0]!, bins[1]!];
  const { data: locker } = await svc.from('locations').select('id').eq('name', 'Locker B').single();
  const shelf = { id: randomUUID(), name: `N-${run}-S`, code: newCode() };
  const onto = await svc
    .from('locations')
    .insert({ id: shelf.id, name: shelf.name, kind: 'shelf', parent_id: locker!.id });
  if (onto.error) throw onto.error;
  const spare = await svc.from('labels').insert({ code: shelf.code });
  if (spare.error) throw spare.error;
  const button = (name: string | RegExp) => page.getByRole('button', { name });
  const typeCode = async (code: string) => {
    await button('Type the code instead').click();
    await page.getByLabel('Label code').fill(code);
    await button('Use this code').click();
  };
  // Lists from photos are off here, so the names are typed.
  const snap = async (name: string) => {
    await button('Snap').click();
    await button('Check the list').click();
    await page.getByLabel('Name').fill(name);
    await button('Choose where 1 thing goes').click();
  };
  const titles = async (place: string) =>
    (await svc.from('items').select('title').eq('location_id', place)).data?.map((i) => i.title);

  await signIn(page);
  await button('Add things from photos').click();
  // Nobody knows yet whose these are, so the place asks.
  await button('I do not know yet').click();

  // The label first, then which bin it is for.
  await snap('Tent');
  await typeCode(first.code);
  await expect(page.getByText('That label is blank')).toBeVisible();
  await page.getByLabel('Find a bin, shelf or spot').fill(run);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/4-blank.png` });
  await button(new RegExp(`^Bin ${first.name}`)).click();
  await page.getByLabel('Name, email or phone').fill('jordan');
  await button(/^Jordan Customer/).click();
  await button(`Add 1 thing to bin ${first.name}`).click();
  await expect(page.getByText(`1 thing added to bin ${first.name}.`)).toBeVisible();

  // The bin first, then its label. One that is in use is refused.
  await snap('Stove');
  await button('Pick from a list').click();
  await page.getByLabel('Find a bin, shelf or spot').fill(second.name);
  await button(new RegExp(`^Bin ${second.name}.*No label yet`)).click();
  await typeCode(first.code);
  await expect(page.getByText('That label is on something already.')).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/5-bare.png` });
  await typeCode(second.code);
  await button(/^Jordan Customer/).click();
  await button(`Add 1 thing to bin ${second.name}`).click();

  // A new shelf takes one too.
  await snap('Drum');
  await typeCode(shelf.code);
  await page.getByLabel('Find a bin, shelf or spot').fill(shelf.name);
  await button(new RegExp(`^Shelf ${shelf.name}`)).click();
  await expect(page.getByText(`Customers share shelf ${shelf.name}.`)).toBeVisible();

  await expect.poll(() => titles(first.id), { timeout: 40_000 }).toEqual(['Tent']);
  await expect.poll(() => titles(second.id), { timeout: 40_000 }).toEqual(['Stove']);
  const bound = await svc.from('labels').select('target_id').eq('code', second.code).single();
  expect(bound.data?.target_id).toBe(second.id);
});
