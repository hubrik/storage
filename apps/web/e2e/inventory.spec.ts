import { execSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { bindLabel, createStorageClient } from '@storage/api';
import { toDataURL } from 'qrcode';
import { labelUrl } from '../src/lib/labels/pdf';
import { STAFF_STATE, signIn } from './auth';
import { pickPlace } from './pick-place';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; PUBLISHABLE_KEY: string; SECRET_KEY: string };

/** Gives every page a camera that shows the QR code last given to showCamera. */
async function fakeCamera(page: Page) {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      const context = canvas.getContext('2d')!;
      const picture = new Image();
      picture.src = sessionStorage.getItem('camera') ?? '';
      await picture.decode();
      const draw = () => {
        context.fillStyle = 'white';
        context.fillRect(0, 0, 640, 480);
        context.drawImage(picture, 200, 120, 240, 240);
      };
      draw();
      setInterval(draw, 50);
      return canvas.captureStream(20);
    };
  });
}

async function showCamera(page: Page, code: string) {
  const picture = await toDataURL(labelUrl('https://stor.ist', code), { width: 240 });
  await page.evaluate((url) => sessionStorage.setItem('camera', url), picture);
}

test.describe('back office inventory', () => {
  test.use({ storageState: STAFF_STATE });
  test.beforeEach(async ({ page }) => {
    await page.goto('/admin');
  });

  test('search finds an item and shows its scan history', async ({ page }) => {
    await page.getByRole('link', { name: 'Inventory' }).click();
    await page.getByLabel('Search').fill('sea kayak');
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.getByText('1 item')).toBeVisible();
    await page.getByRole('link', { name: 'Sea kayak' }).click();
    await expect(page.getByRole('heading', { name: 'Sea kayak' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Scan history' })).toBeVisible();
    await expect(page.getByText('Added')).toBeVisible();
  });

  test('search matches customers and bins', async ({ page }) => {
    await page.goto('/admin/inventory?q=jordan');
    // His stored things and the ones waiting for his booked pickup (seed); other tests may add more.
    await expect(page.getByText(/^\d+ items$/)).toBeVisible();
    await expect(page.getByText('Camping stove')).toBeVisible();
    await page.goto('/admin/inventory?q=B-21');
    await expect(page.getByText('3 items')).toBeVisible();
  });

  test('staff edit item details', async ({ page }) => {
    await page.goto('/admin/inventory?q=board games');
    await page.getByRole('link', { name: 'Board games' }).click();
    await page.getByLabel('Description').fill('Catan and Ticket to Ride.');
    await page.getByRole('button', { name: 'Save details' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  });

  test('staff move a thing from its page', async ({ page }) => {
    const db = createStorageClient(status.API_URL, status.SECRET_KEY, {
      auth: { persistSession: false },
    });
    const run = Date.now().toString(36);
    const { data: thing } = await db
      .from('inventory')
      .select('id, location_id, location_name, owner_id')
      .eq('title', 'Board games')
      .single();
    const { data: from } = await db
      .from('locations')
      .select('parent_id')
      .eq('id', thing!.location_id!)
      .single();
    const { data: made } = await db
      .from('locations')
      .insert([
        { name: `M-${run}-1`, kind: 'bin', parent_id: from!.parent_id },
        { name: `M-${run}-2`, kind: 'bin', parent_id: from!.parent_id },
      ])
      .select('id, name');
    const [bin, taken] = made!;
    const { data: other } = await db
      .from('profiles')
      .select('id')
      .eq('role', 'customer')
      .neq('id', thing!.owner_id!)
      .limit(1)
      .single();
    await db
      .from('rentals')
      .insert({ customer_id: other!.id, location_id: taken!.id, kind: 'bin' });

    await page.goto(`/admin/inventory/${thing!.id}`);
    await page.getByRole('button', { name: 'Move', exact: true }).click();
    const form = page.getByRole('form', { name: 'Move' });
    await form.getByRole('button', { name: `Move from ${thing!.location_name} to` }).click();
    const places = page.getByRole('listbox', { name: 'Places' });
    const option = (name: string) => places.locator(`[role=option][aria-label^="${name},"]`);
    // Another customer's bin and the one it is in are not offered.
    await expect(option(bin!.name)).toBeVisible();
    await expect(option(taken!.name)).toHaveCount(0);
    await expect(option(thing!.location_name!)).toHaveCount(0);
    await page.getByRole('combobox', { name: 'Find a place' }).fill(bin!.name);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/office-pick.png` });
    await option(bin!.name).click();
    await expect(form.getByText('so its owner starts paying for it')).toBeVisible();
    await form.getByRole('button', { name: 'Move it' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Moved.' })).toBeVisible();
    await expect(page.getByText(`${thing!.location_name} → ${bin!.name}`)).toBeVisible();

    // And back, so that other tests find it where the seed put it.
    await page.getByRole('button', { name: 'Move', exact: true }).click();
    await pickPlace(page, form, `Move from ${bin!.name} to`, `${thing!.location_name},`);
    await form.getByRole('button', { name: 'Move it' }).click();
    await expect(page.getByText(`${bin!.name} → ${thing!.location_name}`)).toBeVisible();
    await db.from('rentals').delete().eq('location_id', taken!.id);
  });

  test('staff put a thing straight on a shelf, with its own label', async ({ page }) => {
    const db = createStorageClient(status.API_URL, status.SECRET_KEY, {
      auth: { persistSession: false },
    });
    const run = Date.now().toString(36);
    const { data: thing } = await db
      .from('inventory')
      .select('id, location_id, location_name, owner_id')
      .eq('title', 'Board games')
      .single();
    const { data: locker } = await db.from('locations').select('id').eq('name', 'Room B').single();
    const { data: shelf } = await db
      .from('locations')
      .insert({ name: `W-${run}`, kind: 'shelf', parent_id: locker!.id })
      .select('id, name')
      .single();
    const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
    const code = Array.from(
      { length: 8 },
      () => alphabet[Math.floor(Math.random() * alphabet.length)],
    ).join('');
    await db.from('labels').insert({ code });

    await page.goto(`/admin/inventory/${thing!.id}`);
    await page.getByRole('button', { name: 'Move', exact: true }).click();
    const form = page.getByRole('form', { name: 'Move' });
    await pickPlace(page, form, `Move from ${thing!.location_name} to`, `${shelf!.name},`);
    await expect(
      form.getByText('In a locker by itself it costs its owner $15 a month'),
    ).toBeVisible();
    await form.getByLabel(/^New label for the thing/).fill(code.toLowerCase());
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/office-move.png` });
    await form.getByRole('button', { name: 'Move it' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Moved.' })).toBeVisible();
    const rent = async () =>
      (await db.from('rentals').select('kind, customer_id, ended_at').eq('item_id', thing!.id))
        .data;
    expect(await rent()).toEqual([{ kind: 'shelf', customer_id: thing!.owner_id, ended_at: null }]);

    // The shelf's own page lists it.
    await page.goto(`/admin/locations/${shelf!.id}`);
    await expect(page.getByRole('link', { name: 'Board games' })).toBeVisible();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/office-shelf.png` });

    // Back in its bin, it stops costing anything by itself.
    await page.goto(`/admin/inventory/${thing!.id}`);
    await page.getByRole('button', { name: 'Move', exact: true }).click();
    await pickPlace(page, form, `Move from ${shelf!.name} to`, `${thing!.location_name},`);
    await form.getByRole('button', { name: 'Move it' }).click();
    await expect(page.getByText(`${shelf!.name} → ${thing!.location_name}`)).toBeVisible();
    expect((await rent())!.every((r) => r.ended_at)).toBe(true);
    await db.from('items').update({ label_id: null }).eq('id', thing!.id);
  });

  test('a label batch prints as a PDF', async ({ page, playwright, baseURL }) => {
    await page.getByRole('link', { name: 'Labels' }).click();
    await page.getByLabel('Number of labels').fill('3');
    await page.getByRole('button', { name: 'Make labels' }).click();
    await expect(page.getByText('Made 3 new labels.')).toBeVisible();
    const href = await page
      .getByRole('link', { name: 'Print on 2-inch labels' })
      .getAttribute('href');
    const res = await page.request.get(href!);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toBe('application/pdf');
    // Signed-out requests are refused.
    const anonymous = await playwright.request.newContext({
      baseURL,
      storageState: { cookies: [], origins: [] },
    });
    const denied = await anonymous.get(href!, { maxRedirects: 0 });
    expect(denied.status()).toBe(307);
    expect(denied.headers()['location']).toContain('/sign-in');
    await anonymous.dispose();
  });

  test('the location tree adds a run of bins', async ({ page }) => {
    const suffix = String(Date.now()).slice(-4);
    await page.getByRole('link', { name: 'Locations' }).click();
    await page.getByText('Edit B1', { exact: true }).click();
    const form = page.locator('details[open]');
    await form.getByLabel('Name', { exact: true }).last().fill(`T${suffix}-1`);
    await form.getByLabel('How many').fill('2');
    await form.getByRole('button', { name: 'Add' }).click();
    await expect(form.getByText(`Added T${suffix}-1 to T${suffix}-2.`)).toBeVisible();
    await expect(page.getByText(`T${suffix}-2`, { exact: true })).toBeVisible();
  });

  test('at a location: attach and replace a label, move a thing in, move a bin', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const db = createStorageClient(status.API_URL, status.SECRET_KEY, {
      auth: { persistSession: false },
    });
    const { data: blanks } = await db
      .from('labels')
      .select('code')
      .is('target_id', null)
      .is('retired_at', null)
      .limit(3);
    const [first, second, third] = blanks!.map((l) => l.code);
    // Seeded things share their bin's label, so give one its own.
    const staff = createStorageClient(status.API_URL, status.PUBLISHABLE_KEY, {
      auth: { persistSession: false },
    });
    await staff.auth.signInWithPassword({ email: 'staff@storage.test', password: 'password123' });
    const { data: thing } = await db
      .from('items')
      .select('id, title, location:locations!inner(id, name)')
      .eq('title', 'Board games')
      .single();
    await bindLabel(staff, third!, 'item', thing!.id);
    await fakeCamera(page);
    const bin = `L${String(Date.now()).slice(-6)}`;
    await page.goto('/admin/locations');
    await page.getByText('Edit B1', { exact: true }).click();
    const edit = page.locator('details[open]');
    await edit.getByLabel('Name', { exact: true }).last().fill(bin);
    await edit.getByRole('button', { name: 'Add' }).click();
    await expect(edit.getByText(`Added ${bin}.`)).toBeVisible();
    await page.getByText('Edit B1', { exact: true }).click();

    // On the list. A wrong code stays to be corrected, and a blank label is asked about first.
    const row = page.getByRole('listitem').filter({ hasText: bin }).last();
    await row.getByLabel(`Scan a QR code for ${bin}`).click();
    const typed = row.getByLabel('Or type the code under it');
    await typed.fill('ABC');
    await row.getByRole('button', { name: 'Check' }).click();
    await expect(row.getByText('Type the 8 letters and numbers')).toBeVisible();
    await expect(typed).toHaveValue('ABC');
    await showCamera(page, first!);
    await row.getByRole('button', { name: 'Open the camera' }).click();
    await expect(row.getByText(`${first} is a blank label. Put it on bin ${bin}?`)).toBeVisible();
    await row.getByRole('button', { name: 'Attach label' }).click();
    await expect(row.getByText(`Attached ${first}.`)).toBeVisible();
    await expect(row.getByRole('link', { name: first })).toBeVisible();
    // As it is printed, in two groups.
    await typed.fill(`${second!.slice(0, 4)} ${second!.slice(4)}`.toLowerCase());
    await row.getByRole('button', { name: 'Check' }).click();
    await row.getByRole('button', { name: 'Replace the label' }).click();
    await expect(row.getByRole('link', { name: second })).toBeVisible();
    await typed.fill(first!);
    await row.getByRole('button', { name: 'Check' }).click();
    await expect(row.getByRole('alert')).toContainText('no longer works');

    // On the bin's own page: scan a thing into it, then back where it was.
    const move = async (to: string, code: string) => {
      await showCamera(page, code);
      await page.getByLabel(`Scan a QR code for ${to}`).click();
      await page.getByRole('button', { name: 'Open the camera' }).click();
      await expect(page.getByRole('button', { name: 'Move it here' })).toBeVisible();
      await page.getByRole('button', { name: 'Move it here' }).click();
    };
    await row.getByRole('link', { name: bin, exact: true }).click();
    await expect(page.getByRole('heading', { name: bin })).toBeVisible();
    await move(bin, third!);
    await expect(page.getByText(`Moved ${thing!.title} to bin ${bin}.`)).toBeVisible();
    await expect(page.getByRole('heading', { name: '1 item' })).toBeVisible();

    // Straight onto a shelf, which its owner pays for by the thing.
    const { data: shelf } = await db
      .from('locations')
      .select('id')
      .eq('kind', 'shelf')
      .eq('name', 'B2')
      .single();
    await page.goto(`/admin/locations/${shelf!.id}`);
    await page.getByLabel('Scan a QR code for B2').click();
    await page.getByLabel('Or type the code under it').fill(third!);
    await page.getByRole('button', { name: 'Check' }).click();
    await expect(page.getByText('There it costs its owner $15 a month.')).toBeVisible();
    await page.getByRole('button', { name: 'Move it here' }).click();
    await expect(page.getByText(`Moved ${thing!.title} to locker B2.`)).toBeVisible();
    await page.goto(`/admin/locations/${thing!.location.id}`);
    await move(thing!.location.name, third!);
    await expect(page.getByText(`Moved ${thing!.title} to bin`)).toBeVisible();

    await db.from('items').update({ label_id: null }).eq('id', thing!.id);

    // A bin goes onto another shelf, and not into a bin.
    await page.goto(`/admin/locations/${shelf!.id}`);
    await move('B2', second!);
    await expect(page.getByText(`Moved Bin ${bin} to locker B2.`)).toBeVisible();
    await expect(page.getByRole('link', { name: bin, exact: true })).toBeVisible();
    await page.goto(`/admin/locations/${thing!.location.id}`);
    await page.getByLabel(`Scan a QR code for ${thing!.location.name}`).click();
    await page.getByLabel('Or type the code under it').fill(second!);
    await page.getByRole('button', { name: 'Check' }).click();
    await expect(page.getByText('goes in a locker, not in a bin.')).toBeVisible();
  });

  test('without a camera, it says to type the code', async ({ page }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(new DOMException('no', 'NotAllowedError'));
    });
    await page.goto('/admin/locations');
    await page.getByLabel('Scan a QR code for B1', { exact: true }).click();
    await page.getByRole('button', { name: 'Open the camera' }).click();
    await expect(page.getByText('The camera is blocked.')).toBeVisible();
  });

  test('staff cannot add a region or a site', async ({ page }) => {
    await page.getByRole('link', { name: 'Locations' }).click();
    await expect(page.getByText('Edit Nelson unit', { exact: true })).toBeVisible();
    await expect(page.getByLabel('New region')).toHaveCount(0);
  });
});

test.describe('as an admin', () => {
  test('a region can be added with nothing above it, then a site inside it', async ({ page }) => {
    const name = `Region ${Date.now().toString(36)}`;
    await signIn(page, 'admin@storage.test', '/admin');
    await page.getByRole('link', { name: 'Locations' }).click();
    await page.getByLabel('New region').fill(name);
    await page.getByRole('button', { name: 'Add region' }).click();
    await expect(page.getByText(`Added ${name}.`)).toBeVisible();
    await page.getByText(`Edit ${name}`, { exact: true }).click();
    const form = page.locator('details[open]');
    await form.getByLabel('Name', { exact: true }).last().fill('Test site');
    await form.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(form.getByText('Added Test site.')).toBeVisible();
    await page.getByLabel('New region').fill(name);
    await page.getByRole('button', { name: 'Add region' }).click();
    await expect(page.getByText('That name is already used here.')).toBeVisible();
  });
});

test('a scanned label opens a useful page for anyone', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/l/ABCDEFGH');
  await expect(page.getByRole('heading', { name: 'This is a STOR.IST label' })).toBeVisible();
});
