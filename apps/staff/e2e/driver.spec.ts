import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { execFileSync, execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { AnthropicStandIn } from '../../../packages/api/integration/anthropic-stand-in';

/** The seeded site. */
const SITE_ID = '10000000-0000-4000-a000-000000000002';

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
  const { data: agreement, error: agreementError } = await svc
    .from('legal_documents')
    .select('version')
    .eq('kind', 'agreement')
    .order('version', { ascending: false })
    .limit(1)
    .single();
  if (agreementError) throw agreementError;
  await customer.rpc('accept_agreement', { p_version: agreement.version as number });
  const { data: days } = await customer.rpc('pickup_dates', { p_site_id: SITE_ID, p_count: 1 });
  const pickupId = randomUUID();
  const things = [
    { id: randomUUID(), title: 'Snowshoes', size: 'medium' },
    { id: randomUUID(), title: 'Camp chairs', size: 'large' },
  ];
  const { error } = await customer.rpc('book_pickup', {
    p_pickup_id: pickupId,
    p_site_id: SITE_ID,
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
  return { pickupId, things, codes, name, email };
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

async function typeCode(page: Page, code: string) {
  await page.getByRole('button', { name: 'Type the code instead' }).click();
  await page.getByLabel('Label code').fill(code);
  const use = page.getByRole('button', { name: 'Use this code' });
  // On a phone this size the keyboard covers everything below about 540.
  const box = await use.boundingBox();
  expect(box!.y + box!.height).toBeLessThan(500);
  await use.click();
}

/** These tests type every code, so the fake camera's labels must not be scanned in between. */
async function ignoreCameraLabels(page: Page) {
  await page.addInitScript(() => {
    Object.assign(globalThis, {
      BarcodeDetector: class {
        detect() {
          return Promise.resolve([]);
        }
      },
    });
  });
}

/** A photo to choose on the pickup screen: coloured blocks, 1200 by 900. */
function gearPhoto(): Buffer {
  return execFileSync(
    'ffmpeg',
    '-v error -f lavfi -i testsrc=size=1200x900 -frames:v 1 -f mjpeg -'.split(' '),
    { maxBuffer: 10_000_000 },
  );
}

async function choosePhoto(page: Page) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose a photo from this phone' }).click();
  await (await chooser).setFiles({ name: 'gear.jpg', mimeType: 'image/jpeg', buffer: gearPhoto() });
}

test('one photo lists everything, it all goes in a new bin, and one scan stores it', async ({
  page,
}) => {
  const { pickupId, things, codes, name } = await todaysPickup();
  const svc = admin();
  const claude = new AnthropicStandIn();
  await claude.start();
  const seen = (title: string, booking_line: number | null, left: number, more = {}) => ({
    name: title,
    brand: null,
    model: null,
    maybe_brand: null,
    maybe_model: null,
    category: null,
    kind: null,
    size: 'medium',
    price: 25,
    sure: true,
    booking_line,
    box: { left, top: 100, right: left + 250, bottom: 500 },
    ...more,
  });
  claude.answer = {
    things: [
      seen('Red snowshoes', 1, 50, { brand: 'MSR', maybe_model: 'Lightning Ascent' }),
      seen('Folding camp chair', 2, 350, { maybe_brand: 'Helinox' }),
      seen('Yellow stool', null, 650, { sure: false }),
      seen('Canoe paddle', null, 900, { size: 'oversized' }),
    ],
  };
  try {
    await svc.from('settings').update({ pickup_photo_lists: true }).eq('id', true);
    await ignoreCameraLabels(page);
    await signIn(page, DRIVER);
    await page.getByRole('button', { name: "Today's pickups" }).click();
    await page.getByRole('button', { name: new RegExp(name) }).click();
    await page.getByRole('button', { name: 'Photograph it all' }).click();
    await choosePhoto(page);

    await expect(page.getByRole('heading', { name: 'Check the list' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Take Red snowshoes' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Take Yellow stool' })).not.toBeChecked();
    await expect(page.getByText(/Looks too big for a bin/)).toBeVisible();
    // What was read is filled in. A guess waits for the driver, and is dropped if they say nothing.
    await expect(page.getByText('MSR', { exact: true })).toBeVisible();
    await expect(page.getByText('Maybe Helinox? This is a guess, so check it.')).toBeVisible();
    await page.getByRole('button', { name: 'Yes, it is Lightning Ascent' }).click();
    await expect(page.getByText('MSR Lightning Ascent', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'It fits in the bin' }).click();
    await page.getByLabel('Something missing? Type it').fill('Tent pegs');
    await page.getByRole('button', { name: 'Add it' }).click();
    await page.getByRole('button', { name: 'Pack 4 things in a bin' }).click();
    await typeCode(page, codes[0]!);
    // The stool was not taken: it is still there to pack, or to leave.
    await expect(page.getByRole('heading', { name: 'What is left' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Take Yellow stool' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Take Red snowshoes' })).toBeHidden();
    await page.getByRole('button', { name: 'Done' }).click();

    // Back at the pickup: what was packed is counted, and the customer signs for all of it.
    await page.getByRole('button', { name: 'Customer sign-off: 4 things' }).click();
    await expect(page.getByText(/Tent pegs/).filter({ visible: true })).toBeVisible();
    await page.getByLabel('Your name').fill('Jordan');
    await page.getByRole('button', { name: 'I confirm 4 things' }).click();
    await expect
      .poll(
        async () =>
          (await svc.from('pickups').select('status').eq('id', pickupId).single()).data?.status,
        { timeout: 30_000 },
      )
      .toBe('collected');
  } finally {
    await svc.from('settings').update({ pickup_photo_lists: false }).eq('id', true);
    await claude.stop();
  }

  const { data: packed } = await svc
    .from('pickup_items')
    .select('item:items(id, title, brand, model, status, item_photos(kind))')
    .eq('pickup_id', pickupId);
  const items = (
    packed as unknown as {
      item: { id: string; title: string; brand: string | null; model: string | null };
    }[]
  ).map((p) => p.item);
  expect(items.map((i) => i.title).sort()).toEqual([
    'Canoe paddle',
    'Folding camp chair',
    'Red snowshoes',
    'Tent pegs',
  ]);
  expect(items.find((i) => i.title === 'Red snowshoes')).toMatchObject({
    brand: 'MSR',
    model: 'Lightning Ascent',
  });
  expect(items.find((i) => i.title === 'Folding camp chair')).toMatchObject({
    brand: null,
    model: null,
  });
  // What was booked became the thing in the photo, not a second one.
  expect(items.find((i) => i.title === 'Red snowshoes')?.id).toBe(things[0]!.id);
  await expect
    .poll(
      async () =>
        (
          await svc
            .from('item_photos')
            .select('id', { count: 'exact', head: true })
            .in(
              'item_id',
              items.map((i) => i.id),
            )
        ).count,
      { timeout: 30_000 },
    )
    .toBe(4);

  await page.evaluate(() => localStorage.clear());
  await signIn(page, 'staff@storage.test');
  await page.getByRole('button', { name: 'Receive a pickup' }).click();
  await typeCode(page, codes[0]!);
  // The label just used is often still in view: reading it again is not a mistake.
  await expect(page.getByText(/^4 things came in it/)).toBeVisible();
  await typeCode(page, codes[0]!);
  await expect(page.getByText('That is not a shelf.')).toBeHidden();
  const { data: shelf } = await svc.from('locations').select('id').eq('name', 'B1').single();
  const { data: label } = await svc
    .from('labels')
    .select('code')
    .eq('target_id', shelf!.id)
    .is('retired_at', null)
    .single();
  await typeCode(page, label!.code as string);
  const saved = page.getByText(/^Bin .+ is on B1, with 4 things in it\.$/);
  await expect(saved).toBeVisible();
  await typeCode(page, label!.code as string);
  await page.waitForTimeout(1_000);
  await expect(saved).toBeVisible();
  await expect(page.getByText('That is not a bin, shelf or floor spot.')).toBeHidden();
  await expect
    .poll(
      async () =>
        (
          await svc
            .from('items')
            .select('status')
            .in(
              'id',
              items.map((i) => i.id),
            )
        ).data?.filter((i) => i.status === 'stored').length,
      { timeout: 30_000 },
    )
    .toBe(4);
});

/** What Claude answers for a photo of one thing. */
const oneThing = (title: string, booking_line: number | null = null, more = {}) => ({
  things: [
    {
      name: title,
      brand: null,
      model: null,
      maybe_brand: null,
      maybe_model: null,
      category: null,
      kind: null,
      size: 'medium',
      price: 25,
      sure: true,
      booking_line,
      box: { left: 0, top: 0, right: 500, bottom: 500 },
      ...more,
    },
  ],
});

test('things are snapped one after another, and named while the driver goes on', async ({
  page,
}) => {
  const { pickupId, things, codes, name } = await todaysPickup();
  const svc = admin();
  const claude = new AnthropicStandIn();
  await claude.start();
  claude.queue.push(oneThing('Red snowshoes', 1), oneThing('Blue helmet'), { things: [] });
  claude.answer = oneThing('Green rope');
  const button = (label: string | RegExp) => page.getByRole('button', { name: label });
  try {
    await svc.from('settings').update({ pickup_photo_lists: true }).eq('id', true);
    await ignoreCameraLabels(page);
    await signIn(page, DRIVER);
    await button("Today's pickups").click();
    await button(new RegExp(name)).click();
    await button('Photograph it all').click();
    await button('Snap each thing instead').click();
    for (const count of ['1 thing', '2 things', '3 things', '4 things']) {
      await button('Snap').click();
      await expect(page.getByText(`${count} snapped`)).toBeVisible();
    }
    // A bad one is taken back without leaving the camera.
    await button('Take back the last one').click();
    await expect(page.getByText('3 things snapped')).toBeVisible();
    await button('Check the list').click();

    // Two have names. The third could not be read: it is kept, and tried again.
    await expect(page.getByRole('checkbox', { name: 'Take Red snowshoes' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Take Blue helmet' })).toBeChecked();
    await expect(button('Pack 2 things in a bin')).toBeVisible();
    await button('Try its name again').click();
    await expect(page.getByRole('checkbox', { name: 'Take Green rope' })).toBeChecked();
    await expect(page.getByRole('img', { name: /^Photo of/ })).toHaveCount(3);
    await button('Pack 3 things in a bin').click();
    await typeCode(page, codes[0]!);
    await expect(button('Customer sign-off: 3 things')).toBeVisible();
  } finally {
    await svc.from('settings').update({ pickup_photo_lists: false }).eq('id', true);
    await claude.stop();
  }
  const packed = async () =>
    (
      (
        await svc
          .from('pickup_items')
          .select('item:items(id, title, status, item_photos(kind))')
          .eq('pickup_id', pickupId)
      ).data as unknown as {
        item: { id: string; title: string; status: string; item_photos: { kind: string }[] };
      }[]
    )
      .map((p) => p.item)
      .filter((i) => i.status === 'in_transit');
  // Each has its own photo, and the booked one is still the same thing.
  await expect
    .poll(async () => (await packed()).map((i) => i.item_photos.length), { timeout: 30_000 })
    .toEqual([1, 1, 1]);
  const items = await packed();
  expect(items.map((i) => i.title).sort()).toEqual(['Blue helmet', 'Green rope', 'Red snowshoes']);
  expect(items.find((i) => i.title === 'Red snowshoes')?.id).toBe(things[0]!.id);
});

test('someone brings more for their bin: snapped, checked and added at once', async ({ page }) => {
  const { codes, name, email } = await todaysPickup();
  const svc = admin();
  const { data: shelf } = await svc.from('locations').select('id').eq('name', 'B1').single();
  const binName = `T-${codes[0]}`;
  const { data: bin } = await svc
    .from('locations')
    .insert({ parent_id: shelf!.id, kind: 'bin', name: binName })
    .select('id')
    .single();
  const staff = createClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false },
  });
  await staff.auth.signInWithPassword({ email: 'staff@storage.test', password: 'password123' });
  const bound = await staff.rpc('bind_label', {
    p_code: codes[0],
    p_target_type: 'bin',
    p_target_id: bin!.id,
  });
  expect(bound.error).toBeNull();
  const { data: shelfLabel } = await svc
    .from('labels')
    .select('code')
    .eq('target_id', shelf!.id)
    .is('retired_at', null)
    .single();

  const claude = new AnthropicStandIn();
  await claude.start();
  claude.queue.push(oneThing('Blue helmet', null, { brand: 'Petzl' }));
  claude.answer = oneThing('Green rope');
  const button = (label: string | RegExp) => page.getByRole('button', { name: label });
  try {
    await svc.from('settings').update({ pickup_photo_lists: true }).eq('id', true);
    await ignoreCameraLabels(page);
    await signIn(page, 'staff@storage.test');
    await button('Start intake').click();
    await page.getByLabel('Name, email or phone').fill(name);
    await page.getByText(name, { exact: true }).click();
    await typeCode(page, codes[0]!);
    await button('Snap').click();
    await expect(page.getByText('1 thing snapped')).toBeVisible();
    await button('Snap').click();
    await expect(page.getByText('2 things snapped')).toBeVisible();

    // Leaving now would lose them.
    await button('Finish').click();
    await expect(page.getByText('2 things are not in the bin yet.')).toBeVisible();
    await button('Go back').click();

    await button('Check the list').click();
    await expect(page.getByText('Petzl', { exact: true })).toBeVisible();
    await button(`Add 2 things to ${binName}`).click();
    await expect(page.getByText(`Bin ${binName} · 2 added`)).toBeVisible();
    await button(`Done with ${binName}: scan shelf`).click();
    await typeCode(page, shelfLabel!.code as string);
    await expect(page.getByText(/2 items · 1 done/)).toBeVisible();
  } finally {
    await svc.from('settings').update({ pickup_photo_lists: false }).eq('id', true);
    await claude.stop();
  }

  const { data: owner } = await svc.from('profiles').select('id').eq('email', email).single();
  const stored = async () =>
    (
      await svc
        .from('items')
        .select('title, brand, item_photos(kind)')
        .eq('owner_id', owner!.id)
        .eq('location_id', bin!.id)
        .eq('status', 'stored')
        .order('title')
    ).data;
  await expect.poll(stored, { timeout: 30_000 }).toEqual([
    { title: 'Blue helmet', brand: 'Petzl', item_photos: [{ kind: 'intake' }] },
    { title: 'Green rope', brand: null, item_photos: [{ kind: 'intake' }] },
  ]);
});

test('a refused label never counts, and can be done again or removed', async ({ page }) => {
  const { things, codes, name, pickupId } = await todaysPickup();
  const svc = admin();
  const { data: shelf } = await svc.from('locations').select('id').eq('name', 'B1').single();
  const { data: used } = await svc
    .from('labels')
    .select('code')
    .eq('target_id', shelf!.id)
    .is('retired_at', null)
    .single();
  await ignoreCameraLabels(page);
  await signIn(page, DRIVER);
  await expect(page.getByRole('button', { name: "Today's pickups" })).toBeVisible();
  // Left behind by an earlier version: a scan the server refused, already removed from the queue.
  await page.evaluate(
    ([pickup, itemId]) =>
      localStorage.setItem(
        'storage.staff.doorScans.v1',
        JSON.stringify({
          date: new Date().toLocaleDateString('en-CA'),
          scans: [
            {
              kind: 'door_scan',
              pickupId: pickup,
              itemId,
              labelCode: '33EZN257',
              title: 'Ghost couch',
              size: 'oversized',
            },
          ],
        }),
      ),
    [pickupId, randomUUID()],
  );
  await page.getByRole('button', { name: "Today's pickups" }).click();
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await expect(page.getByText('0 OF 2 SCANNED', { exact: true })).toBeVisible();
  await expect(page.getByText('Ghost couch')).toBeHidden();

  // With signal, a label that is on something is refused as it is scanned.
  const labelIt = (title: string) =>
    page.getByRole('button', { name: `${title}, label and scan` }).click();
  await labelIt(things[0]!.title);
  await typeCode(page, used!.code as string);
  await expect(page.getByText(/^That label is already used/)).toBeVisible();

  // Without an answer it counts for now, and shows as not saved once the server refuses it.
  await page.route('**/rpc/lookup_label', (route) => route.abort());
  await typeCode(page, used!.code as string);
  await page.getByRole('button', { name: 'Take photo' }).click();
  const refused = page.getByRole('button', { name: `${things[0]!.title}, not saved` });
  await expect(refused).toBeVisible();
  await expect(page.getByText('0 OF 2 SCANNED', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fix 1 not saved first' })).toBeVisible();
  await refused.click();
  await typeCode(page, codes[0]!);
  await page.getByRole('button', { name: 'Take photo' }).click();
  await expect(page.getByText('1 OF 2 SCANNED', { exact: true })).toBeVisible();

  // One added at the door and refused goes from the list when it is removed.
  await page.getByRole('button', { name: 'Add a thing not on the list' }).click();
  await page.getByLabel('What is it?').fill('Big sled');
  await page.getByRole('radio').last().click();
  await page.getByRole('button', { name: 'Next: scan its label' }).click();
  await typeCode(page, used!.code as string);
  await page.getByRole('button', { name: 'Take photo' }).click();
  await expect(page.getByRole('button', { name: 'Big sled, not saved' })).toBeVisible();
  await page.getByRole('button', { name: /need a look/ }).click();
  await page.getByRole('button', { name: 'Remove' }).first().click();
  await expect(page.getByText('Everything is sent.')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByText('Big sled').filter({ visible: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Customer sign-off: 1 things' }).click();
  await page.getByLabel('Your name').fill('Jordan');
  await page.getByRole('button', { name: 'I confirm 1 thing' }).click();
  await expect
    .poll(
      async () =>
        (await svc.from('pickups').select('status').eq('id', pickupId).single()).data?.status,
      { timeout: 30_000 },
    )
    .toBe('collected');
});

test('one pickup goes in two bins, and the list can change after the sign-off', async ({
  page,
}) => {
  const { things, codes, name, pickupId } = await todaysPickup();
  const svc = admin();
  const [first, second] = [things[0]!, things[1]!];
  const button = (label: string | RegExp) => page.getByRole('button', { name: label });
  await ignoreCameraLabels(page);
  await signIn(page, DRIVER);
  await button("Today's pickups").click();
  await button(new RegExp(name)).click();
  await button('Photograph it all').click();
  await button('Type the list instead').click();
  await button('Untick all').click();
  await page.getByRole('checkbox', { name: `Take ${first.title}` }).click();
  await button('Pack 1 thing in a bin').click();
  await typeCode(page, codes[0]!);
  await expect(page.getByRole('heading', { name: 'What is left' })).toBeVisible();
  await page.getByRole('checkbox', { name: `Take ${second.title}` }).click();
  await button('Pack 1 thing in a bin').click();
  await typeCode(page, codes[1]!);
  await expect(page.getByText(/^Bin B-\d+: 1 · Bin B-\d+: 1$/)).toBeVisible();

  const sign = async (n: number) => {
    await button(`Customer sign-off: ${n} things`).click();
    await page.getByLabel('Your name').fill('Jordan');
    await button(new RegExp(`I confirm ${n} thing`)).click();
    await expect
      .poll(
        async () =>
          (await svc.from('pickups').select('collected_count').eq('id', pickupId).single()).data
            ?.collected_count,
        { timeout: 30_000 },
      )
      .toBe(n);
  };
  await sign(2);

  await button(new RegExp(name)).click();
  await expect(button(`Change ${first.title}`)).toBeHidden();
  await button('Change the list').click();
  await expect(page.getByText(/the customer signs again/)).toBeVisible();
  await button('Change the list').click();

  // A new name, and from the first bin into the second.
  await button(`Change ${first.title}`).click();
  await page.getByLabel('Name', { exact: true }).fill('Tall snowshoes');
  await page.getByLabel('Brand', { exact: true }).fill('MSR');
  await button('Save').click();
  await expect(page.getByRole('heading', { name: 'Tall snowshoes' })).toBeVisible();
  await button(/^Take it out of bin/).click();
  await button('Put it in a bin').click();
  await button('Pack 1 thing in a bin').click();
  await typeCode(page, codes[1]!);
  await expect(page.getByText(/^Bin B-\d+: 2$/)).toBeVisible();

  // The other one stays with the customer after all.
  await button(`Change ${second.title}`).click();
  await button('It is not going').click();
  await button('Take it off the list').click();
  await expect(page.getByText('1 OF 1 SCANNED', { exact: true })).toBeVisible();
  await sign(1);

  const { data: left } = await svc
    .from('pickup_items')
    .select('item:items(title, brand, status)')
    .eq('pickup_id', pickupId);
  expect(left).toEqual([{ item: { title: 'Tall snowshoes', brand: 'MSR', status: 'in_transit' } }]);
  const { data: past } = await svc
    .from('pickup_past_sign_offs')
    .select('collected_count')
    .eq('pickup_id', pickupId);
  expect(past).toEqual([{ collected_count: 2 }]);
});

test('with photo lists switched off, the driver still packs a typed list', async ({ page }) => {
  const { name, codes, pickupId } = await todaysPickup();
  await ignoreCameraLabels(page);
  await signIn(page, DRIVER);
  await page.getByRole('button', { name: "Today's pickups" }).click();
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await page.getByRole('button', { name: 'Photograph it all' }).click();
  await choosePhoto(page);
  await expect(page.getByText('Lists from photos are switched off.')).toBeVisible();
  await page.getByRole('button', { name: 'Pack 2 things in a bin' }).click();
  await typeCode(page, codes[0]!);
  await expect(page.getByRole('button', { name: 'Customer sign-off: 2 things' })).toBeVisible();
  const { count } = await admin()
    .from('pickup_loads')
    .select('id', { count: 'exact', head: true })
    .eq('pickup_id', pickupId);
  expect(count).toBe(1);
});

test('staff label a new bin, receive a pickup into it and take the shop photo', async ({
  page,
}) => {
  const { pickupId, things, codes, name } = await todaysPickup();
  const svc = admin();
  const driver = createClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false },
  });
  await driver.auth.signInWithPassword({ email: DRIVER, password: 'password123' });
  for (const [i, thing] of things.entries()) {
    const { error } = await driver.rpc('door_scan', {
      p_pickup_id: pickupId,
      p_item_id: thing.id,
      p_label_code: codes[i],
    });
    if (error) throw error;
  }
  const signed = await driver.rpc('sign_off_pickup', {
    p_pickup_id: pickupId,
    p_name: name,
    p_count: 2,
  });
  if (signed.error) throw signed.error;

  const binName = `N-${Date.now().toString(36)}`;
  const { data: shelf } = await svc.from('locations').select('id').eq('name', 'B1').single();
  const { data: bin } = await svc
    .from('locations')
    .insert({ parent_id: shelf!.id, kind: 'bin', name: binName })
    .select()
    .single();
  const binCode = newCode();
  await svc.from('labels').insert({ code: binCode });

  await ignoreCameraLabels(page);
  await signIn(page, 'staff@storage.test');
  await page.getByRole('button', { name: 'Label a bin or shelf' }).click();
  await page.getByLabel('Find a bin, shelf or spot').fill(binName);
  await page.getByRole('button', { name: new RegExp(binName) }).click();
  await typeCode(page, binCode);
  await expect(page.getByText(`Bin ${binName} is now ${binCode}.`)).toBeVisible();
  await page.getByRole('button', { name: 'Home' }).click();

  await page.getByRole('button', { name: 'Receive a pickup' }).click();
  // A slip says so and keeps the form open; the camera is one tap away.
  await page.getByRole('button', { name: 'Type the code instead' }).click();
  await page.getByLabel('Label code').fill('ABC');
  await page.getByRole('button', { name: 'Use this code' }).click();
  await expect(page.getByText(/That is not a label code/)).toBeVisible();
  await page.getByRole('button', { name: 'Use the camera instead' }).click();
  await typeCode(page, binCode);
  await expect(page.getByRole('heading', { name: `Into ${binName}` })).toBeVisible();
  // The first with its photo; the second without, then again to add one.
  await typeCode(page, codes[0]!);
  await page.getByRole('button', { name: 'Take photo' }).click();
  await expect(page.getByText('1 scanned in')).toBeVisible();
  await typeCode(page, codes[1]!);
  await page.getByRole('button', { name: 'Store it without a photo' }).click();
  await expect(page.getByText('2 scanned in')).toBeVisible();

  const ids = things.map((t) => t.id);
  await expect
    .poll(
      async () =>
        (await svc.from('items').select('status, location_id').in('id', ids)).data?.filter(
          (i) => i.status === 'stored' && i.location_id === bin!.id,
        ).length,
      { timeout: 30_000 },
    )
    .toBe(2);
  // The app leaves a thing it just finished alone for five seconds.
  await page.waitForTimeout(5_500);
  await typeCode(page, codes[1]!);
  await expect(page.getByText(/Already stored/)).toBeVisible();
  await page.getByRole('button', { name: 'Take photo' }).click();
  await expect
    .poll(
      async () =>
        (
          await svc
            .from('item_photos')
            .select('id', { count: 'exact', head: true })
            .in('item_id', ids)
            .eq('kind', 'intake')
        ).count,
      { timeout: 30_000 },
    )
    .toBe(2);
});

test('look up says where a thing is and whose; hand over asks before it goes', async ({ page }) => {
  const { pickupId, things, codes, name, email } = await todaysPickup();
  const svc = admin();
  const as = async (who: string) => {
    const db = createClient(status.API_URL, status.PUBLISHABLE_KEY, {
      auth: { persistSession: false },
    });
    const { error } = await db.auth.signInWithPassword({ email: who, password: 'password123' });
    if (error) throw error;
    return async (fn: string, args: object) => {
      const { error } = await db.rpc(fn, args);
      if (error) throw error;
    };
  };
  const labelOf = async (place: string) => {
    const { data: location } = await svc.from('locations').select('id').eq('name', place).single();
    const { data } = await svc
      .from('labels')
      .select('code')
      .eq('target_id', location!.id)
      .is('retired_at', null)
      .single();
    return data!.code as string;
  };

  // Collected at the door, stored in a bin, then asked for and pulled to the collection shelf.
  const driver = await as(DRIVER);
  for (const [i, thing] of things.entries())
    await driver('door_scan', {
      p_pickup_id: pickupId,
      p_item_id: thing.id,
      p_label_code: codes[i],
    });
  await driver('sign_off_pickup', { p_pickup_id: pickupId, p_name: name, p_count: 2 });
  const staff = await as('staff@storage.test');
  // A bin of its own: a bin that someone else rents is refused.
  const { data: shelf } = await svc.from('locations').select('id').eq('name', 'B1').single();
  const { data: bin } = await svc
    .from('locations')
    .insert({ parent_id: shelf!.id, kind: 'bin', name: `H-${Date.now().toString(36)}` })
    .select()
    .single();
  const binCode = newCode();
  await svc.from('labels').insert({
    code: binCode,
    target_type: 'bin',
    target_id: bin!.id,
    assigned_at: new Date().toISOString(),
  });
  await staff('receive_item', { p_container_code: binCode, p_item_code: codes[0] });
  const start = new Date(Date.now() + 48 * 3_600_000);
  const { data: win } = await svc
    .from('collection_windows')
    .insert({
      site_id: SITE_ID,
      starts_at: start.toISOString(),
      ends_at: new Date(start.getTime() + 3_600_000).toISOString(),
      capacity: 1,
    })
    .select()
    .single();
  const customer = await as(email);
  await customer('book_collection', {
    p_booking_id: randomUUID(),
    p_window_id: win!.id,
    p_item_ids: [things[0]!.id],
  });
  await staff('pull_item', {
    p_item_id: things[0]!.id,
    p_shelf_code: await labelOf('A2 collection'),
  });

  await ignoreCameraLabels(page);
  await signIn(page, 'staff@storage.test');
  await page.getByRole('button', { name: 'Look up' }).click();
  await typeCode(page, codes[0]!);
  await expect(page.getByText(`Belongs to ${name}`)).toBeVisible();
  await expect(page.getByText(/^Where: Shelf A2 collection, Locker A, /)).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();

  await page.getByRole('button', { name: 'Hand over' }).click();
  await typeCode(page, codes[0]!);
  await expect(page.getByText(things[0]!.title, { exact: true })).toBeVisible();
  await expect(page.getByText(`Belongs to ${name}`)).toBeVisible();
  await expect(page.getByText('Nothing to pay.')).toBeVisible();
  const itemStatus = async () =>
    (await svc.from('items').select('status').eq('id', things[0]!.id).single()).data?.status;
  // Scanning alone hands nothing over.
  expect(await itemStatus()).toBe('ready');
  await page.getByRole('button', { name: 'Hand over' }).click();
  await expect(page.getByText(`Handed over: ${things[0]!.title}`)).toBeVisible();
  expect(await itemStatus()).toBe('returned');
});

test('a sold thing can be pulled from the pick list', async ({ page }) => {
  const svc = admin();
  const title = "Kids' bike";
  const { data: item } = await svc.from('items').select('id').eq('title', title).single();
  // Bought through the shop's own sale path, then booked for tomorrow.
  const token = randomUUID();
  const paid = await svc.rpc('record_storefront_payment', {
    p_session_id: `cs_${token}`,
    p_payment_intent_id: `pi_${token}`,
    p_item_id: item!.id,
    p_amount: 6000,
    p_buyer_token: token,
    p_buyer_name: 'Pat',
    p_buyer_email: 'pat@buyer.test',
    p_buyer_phone: '250-555-0199',
  });
  if (paid.error) throw paid.error;
  const start = new Date(Date.now() + 24 * 3_600_000);
  const { data: win } = await svc
    .from('collection_windows')
    .insert({
      site_id: SITE_ID,
      starts_at: start.toISOString(),
      ends_at: new Date(start.getTime() + 3_600_000).toISOString(),
      capacity: 1,
    })
    .select()
    .single();
  const booked = await svc.rpc('book_buyer_collection', { p_token: token, p_window_id: win!.id });
  if (booked.error) throw booked.error;

  await ignoreCameraLabels(page);
  await signIn(page, 'staff@storage.test');
  await page.getByRole('button', { name: 'Pick list' }).click();
  await page.getByRole('button', { name: 'Tomorrow' }).click();
  const row = page.getByRole('button', { name: new RegExp(title) });
  await expect(row).not.toContainText('pulled');
  await row.click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();

  // Put it back on sale for the next run.
  const { data: order } = await svc.from('orders').select('id').eq('buyer_token', token).single();
  const undone = await svc.rpc('cancel_order', {
    p_order_id: order!.id,
    p_refund_id: `re_${token}`,
    p_reason: 'Test',
  });
  expect(undone.error).toBeNull();
});
