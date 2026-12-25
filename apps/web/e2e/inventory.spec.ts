import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { createStorageClient } from '@storage/api';
import { STAFF_STATE } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string };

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
    const to = form.getByLabel(`Move from ${thing!.location_name} to`);
    // Another customer's bin and the one it is in are not offered.
    await expect(to.locator(`option[value="${taken!.id}"]`)).toHaveCount(0);
    await expect(to.locator(`option[value="${thing!.location_id}"]`)).toHaveCount(0);
    await to.selectOption(bin!.id);
    await expect(form.getByText('so its owner starts paying for it')).toBeVisible();
    await form.getByRole('button', { name: 'Move it' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Moved.' })).toBeVisible();
    await expect(page.getByText(`${thing!.location_name} → ${bin!.name}`)).toBeVisible();

    // And back, so that other tests find it where the seed put it.
    await page.getByRole('button', { name: 'Move', exact: true }).click();
    await form.getByLabel(`Move from ${bin!.name} to`).selectOption(thing!.location_id!);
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
    const { data: locker } = await db
      .from('locations')
      .select('id')
      .eq('name', 'Locker B')
      .single();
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
    await form.getByLabel(`Move from ${thing!.location_name} to`).selectOption(shelf!.id);
    await expect(
      form.getByText('On a shelf by itself it costs its owner $15 a month'),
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
    await form.getByLabel(`Move from ${shelf!.name} to`).selectOption(thing!.location_id!);
    await form.getByRole('button', { name: 'Move it' }).click();
    await expect(page.getByText(`${shelf!.name} → ${thing!.location_name}`)).toBeVisible();
    expect((await rent())!.every((r) => r.ended_at)).toBe(true);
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

  test('a printed label is attached to a bin, then replaced', async ({ page }) => {
    const db = createStorageClient(status.API_URL, status.SECRET_KEY, {
      auth: { persistSession: false },
    });
    const { data: blanks } = await db
      .from('labels')
      .select('code')
      .is('target_id', null)
      .is('retired_at', null)
      .limit(2);
    const [first, second] = blanks!.map((l) => l.code);
    const bin = `L${String(Date.now()).slice(-6)}`;
    await page.getByRole('link', { name: 'Locations' }).click();
    await page.getByText('Edit B1', { exact: true }).click();
    const edit = page.locator('details[open]');
    await edit.getByLabel('Name', { exact: true }).last().fill(bin);
    await edit.getByRole('button', { name: 'Add' }).click();
    await expect(edit.getByText(`Added ${bin}.`)).toBeVisible();
    await page.getByText('Edit B1', { exact: true }).click();

    const row = page.getByRole('listitem').filter({ hasText: bin }).last();
    await row.getByLabel(`Attach label for ${bin}`).click();
    const code = row.getByLabel('Code on the label');
    await code.fill('ABC');
    await row.getByRole('button', { name: 'Attach label' }).click();
    await expect(row.getByText('Type the 8 letters and numbers')).toBeVisible();
    await expect(code).toHaveValue('ABC');
    // As it is printed: in two groups.
    await code.fill(`${first!.slice(0, 4)} ${first!.slice(4)}`.toLowerCase());
    await row.getByRole('button', { name: 'Attach label' }).click();
    await expect(row.getByText(`Attached ${first}.`)).toBeVisible();
    await expect(row.getByRole('link', { name: first })).toBeVisible();

    // As a handheld scanner types it: the whole address.
    await code.fill(`https://stor.ist/l/${second}`);
    await row.getByRole('button', { name: 'Replace label' }).click();
    await expect(row.getByRole('link', { name: second })).toBeVisible();
    await code.fill(first!);
    await row.getByRole('button', { name: 'Replace label' }).click();
    await expect(row.getByRole('alert')).toBeVisible();
    await expect(row.getByRole('link', { name: second })).toBeVisible();
  });

  test('a region can be added with nothing above it, then a site inside it', async ({ page }) => {
    const name = `Region ${Date.now().toString(36)}`;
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
