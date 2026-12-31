import { randomUUID } from 'node:crypto';
import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { createStorageClient } from '@storage/api';
import { STAFF_STATE } from './auth';
import { pickPlace } from './pick-place';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string };
const NELSON = '10000000-0000-4000-a000-000000000002';

test.use({ storageState: STAFF_STATE });

test('the map goes from the site to a locker to a bin, and to the thing in it', async ({
  page,
}) => {
  await page.goto(`/admin/map?place=${NELSON}`);
  const map = page.getByRole('group', { name: 'Map of Nelson unit' });
  await expect(map.getByRole('link', { name: /^O-2, in use/ })).toBeVisible();
  await map.getByRole('link', { name: /^Room B/ }).click();
  const locker = page.getByRole('group', { name: 'Map of Room B' });
  await locker.getByRole('link', { name: 'B-21, in use' }).click();
  const panel = page.getByRole('region', { name: 'B-21' });
  await expect(panel.getByText('In B3')).toBeVisible();
  await panel.getByRole('link', { name: 'Stand mixer' }).click();
  await page.getByRole('link', { name: 'Show on the map' }).click();
  await expect(page.getByRole('region', { name: 'B-21' })).toBeVisible();
});

test('the map is under Locations in the menu', async ({ page }) => {
  await page.goto('/admin');
  const menu = page.getByRole('navigation', { name: 'Back office' });
  await menu.getByRole('link', { name: 'Map' }).click();
  await expect(page).toHaveURL(/\/admin\/map/);
  await expect(menu.getByRole('link', { name: 'Map' })).toHaveAttribute('aria-current', 'page');
});

test('on a phone the menu slides out, and closes when a page is chosen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin');
  const menu = page.getByRole('navigation', { name: 'Back office' });
  await expect(menu).toBeHidden();
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(menu).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await page.getByRole('button', { name: 'Menu' }).click();
  await menu.getByRole('link', { name: 'Customers' }).click();
  await expect(page).toHaveURL(/\/admin\/customers/);
  await expect(menu).toBeHidden();
});

test('a site gets a floor, and a locker is put on it', async ({ page }) => {
  const db = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const site = { id: randomUUID(), name: `Floors ${Date.now().toString(36)}` };
  const region = '10000000-0000-4000-a000-000000000001';
  const made = await db.from('locations').insert({ ...site, parent_id: region, kind: 'site' });
  expect(made.error).toBeNull();
  await db.from('locations').insert({ parent_id: site.id, kind: 'locker', name: 'Cold room' });
  // Staff see a new site once they are added to it.
  const sam = await db.from('profiles').select('id').eq('email', 'staff@storage.test').single();
  await db.from('site_members').insert({ profile_id: sam.data!.id, site_id: site.id });
  try {
    await page.goto('/admin/locations');
    const form = page.locator('details[open]');
    await page.getByText(`Edit ${site.name}`).click();
    for (const name of ['Main floor', 'Upstairs']) {
      await form.locator('select[name=kind]').selectOption('floor');
      await form.getByPlaceholder('B-41').fill(name);
      await form.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(form.getByText(`Added ${name}.`)).toBeVisible();
    }
    await page.reload();
    await page.getByText('Edit Cold room').click();
    await pickPlace(page, page, 'Floor', 'Upstairs');
    await page.getByRole('button', { name: 'Move Cold room' }).click();
    const upstairs = page
      .getByRole('listitem')
      .filter({ hasText: 'Edit Upstairs' })
      .filter({ hasNotText: 'Edit Main floor' });
    await expect(upstairs.getByText('Edit Cold room')).toBeVisible();

    // The top floor is first, and the locker is on it.
    await page.goto(`/admin/map?place=${site.id}`);
    await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText([
      'Upstairs',
      'Main floor',
      site.name,
    ]);
    await page
      .getByRole('group', { name: 'Map of Upstairs' })
      .getByRole('link', { name: /^Cold room/ })
      .click();
    await expect(page.getByText('Nothing in Cold room yet.')).toBeVisible();
  } finally {
    const { data: floors } = await db.from('locations').select('id').eq('parent_id', site.id);
    await db
      .from('locations')
      .delete()
      .in(
        'parent_id',
        floors!.map((f) => f.id),
      );
    await db.from('locations').delete().eq('parent_id', site.id);
    await db.from('locations').delete().eq('id', site.id);
  }
});

test('a shelf gets levels, and its bins are put above each other', async ({ page }) => {
  const db = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const locker = { id: randomUUID(), parent_id: NELSON, name: `Levels ${Date.now().toString(36)}` };
  const shelf = { id: randomUUID(), parent_id: locker.id, name: 'Rack' };
  const names = ['K-1', 'K-2', 'K-3'];
  expect((await db.from('locations').insert({ ...locker, kind: 'locker' })).error).toBeNull();
  await db.from('locations').insert({ ...shelf, kind: 'shelf' });
  await db
    .from('locations')
    .insert(names.map((name) => ({ parent_id: shelf.id, kind: 'bin' as const, name })));
  try {
    await page.goto(`/admin/map?place=${shelf.id}`);
    await page.getByRole('link', { name: /Add levels to Rack/ }).click();
    await page.getByRole('combobox', { name: 'Levels' }).selectOption('2');
    // Stacked in order: K-2 above K-1, and K-3 next to it.
    await expect(page.getByRole('button', { name: 'K-2, level 2, place 1' })).toBeVisible();
    await page.getByRole('button', { name: 'K-3, level 1, place 2' }).click();
    await page.getByRole('button', { name: 'K-1, level 1, place 1' }).click();
    await page
      .getByRole('button', { name: 'K-1, level 1, place 2' })
      .dragTo(page.getByRole('button', { name: 'Empty place, level 2, place 2' }));
    await page.getByRole('button', { name: 'Save locker' }).click();

    const front = page.getByRole('table', { name: 'Rack from the front' });
    await front.getByRole('link', { name: 'K-3' }).click();
    await expect(page.getByText('In Rack, level 1, under K-2')).toBeVisible();
    const { data } = await db
      .from('locations')
      .select('name, bin_level, bin_slot')
      .eq('parent_id', shelf.id)
      .order('name');
    expect(data).toEqual([
      { name: 'K-1', bin_level: 2, bin_slot: 2 },
      { name: 'K-2', bin_level: 2, bin_slot: 1 },
      { name: 'K-3', bin_level: 1, bin_slot: 1 },
    ]);

    // On the left wall the top of the map is on your right, so the front turns around.
    await db.from('locations').update({ map_width: 240, map_depth: 240 }).eq('id', locker.id);
    await db
      .from('locations')
      .update({ map_x: 0, map_y: 0, map_width: 24, map_depth: 96 })
      .eq('id', shelf.id);
    await page.goto(`/admin/map?place=${shelf.id}`);
    await expect(front.getByRole('link')).toHaveText(['K-1', 'K-2', 'K-3']);
    await page.getByRole('link', { name: 'arrange the bins in Rack' }).click();
    await expect(page.getByRole('button', { name: 'K-3, level 1, place 2' })).toBeVisible();
    // On the right wall it is the other way.
    await db.from('locations').update({ map_x: 216 }).eq('id', shelf.id);
    await page.goto(`/admin/map?place=${shelf.id}`);
    await expect(front.getByRole('link')).toHaveText(['K-2', 'K-1', 'K-3']);
  } finally {
    await db.from('locations').delete().eq('parent_id', shelf.id);
    await db.from('locations').delete().eq('id', shelf.id);
    await db.from('locations').delete().eq('id', locker.id);
  }
});

test('a locker is measured and its shelves are dragged into place', async ({ page }) => {
  const db = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const locker = { id: randomUUID(), parent_id: NELSON, name: `Map ${Date.now().toString(36)}` };
  const shelves = ['M1', 'M2'].map((name) => ({ id: randomUUID(), parent_id: locker.id, name }));
  const made = await db.from('locations').insert({ ...locker, kind: 'locker' });
  expect(made.error).toBeNull();
  await db.from('locations').insert(shelves.map((s) => ({ ...s, kind: 'shelf' as const })));
  try {
    await page.goto(`/admin/map?place=${locker.id}`);
    await expect(page.getByText(/Nobody has measured/)).toBeVisible();
    await page.getByRole('link', { name: `Arrange ${locker.name}` }).click();
    await page.getByLabel('Width', { exact: true }).fill('10');
    await page.getByLabel('Depth', { exact: true }).fill('8');
    await page.keyboard.press('Enter');
    await page.getByLabel('Door').selectOption('bottom');

    // The top right corner is not in the room.
    await page.getByRole('button', { name: 'Cut out a corner' }).click();
    await page.getByRole('spinbutton', { name: 'From the left' }).fill('9');
    await page.getByRole('spinbutton', { name: 'Its width' }).fill('1');
    await page.getByRole('spinbutton', { name: 'Its depth' }).fill('2');
    await page.keyboard.press('Enter');
    await page.getByRole('spinbutton', { name: 'From the left' }).fill('9');
    await page.keyboard.press('Enter');

    // Dragged down by 3 feet, whatever size the plan is drawn at.
    const shelf = page.getByRole('button', { name: /^M1,/ });
    await expect(shelf).toHaveAccessibleName(/0 feet from the left, 0 feet from the top/);
    const box = (await shelf.boundingBox())!;
    const foot = box.width / 4;
    await page.mouse.move(box.x + foot, box.y + foot / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + foot, box.y + foot * 3.5, { steps: 5 });
    await page.mouse.up();
    await expect(shelf).toHaveAccessibleName(/0 feet from the left, 3 feet from the top/);
    // And one step to the right with the keyboard.
    await shelf.press('ArrowRight');
    await expect(shelf).toHaveAccessibleName(/0.5 feet from the left, 3 feet from the top/);

    await page.getByRole('button', { name: /^M2,/ }).click();
    await page.getByRole('button', { name: 'Turn it' }).click();
    await page.getByRole('spinbutton', { name: 'From the left' }).fill('8.5');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Going through a wall: M2.')).toBeVisible();
    await page.getByRole('spinbutton', { name: 'From the top' }).fill('2');
    await page.getByRole('button', { name: 'Save map' }).click();
    await expect(page.getByText('Seen from above, to scale.')).toBeVisible();

    const { data } = await db
      .from('locations')
      .select('name, map_x, map_y, map_width, map_depth')
      .eq('parent_id', locker.id)
      .order('name');
    expect(data).toEqual([
      { name: 'M1', map_x: 6, map_y: 36, map_width: 48, map_depth: 18 },
      { name: 'M2', map_x: 102, map_y: 24, map_width: 18, map_depth: 48 },
    ]);
    const shape = await db.from('locations').select('map_cutouts').eq('id', locker.id).single();
    expect(shape.data?.map_cutouts).toEqual([{ x: 108, y: 0, width: 12, depth: 24 }]);
  } finally {
    await db.from('locations').delete().eq('parent_id', locker.id);
    await db.from('locations').delete().eq('id', locker.id);
  }
});

test('an area is resized on the map of its floor', async ({ page }) => {
  const db = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const floor = { id: randomUUID(), parent_id: NELSON, name: `Floor ${Date.now().toString(36)}` };
  const area = { id: randomUUID(), parent_id: floor.id, name: 'Office Closet' };
  const made = await db.from('locations').insert({
    ...floor,
    kind: 'floor',
    floor_number: 9,
    map_width: 324,
    map_depth: 240,
  });
  expect(made.error).toBeNull();
  await db.from('locations').insert({
    ...area,
    kind: 'locker',
    map_x: 0,
    map_y: 60,
    map_width: 48,
    map_depth: 36,
  });
  const shelf = { parent_id: area.id, kind: 'shelf' as const, name: 'Hooks' };
  await db.from('locations').insert({ ...shelf, map_x: 0, map_y: 0, map_width: 36, map_depth: 12 });
  try {
    await page.goto(`/admin/map?place=${floor.id}&arrange=1`);
    const closet = page.getByRole('button', { name: /^Office Closet,/ });
    await closet.click();
    await expect(page.getByText(/cannot get smaller than 3 by 1 feet/)).toBeVisible();
    const width = page.getByRole('spinbutton', { name: 'Its width' });
    const depth = page.getByRole('spinbutton', { name: 'Its depth' });
    await expect(width).toHaveValue('4');

    // From one place on the plan to another, in feet.
    const plan = page.getByLabel(`Arrange ${floor.name}`);
    const drag = async (from: [number, number], to: [number, number]) => {
      const on = (feet: [number, number]) =>
        plan.evaluate((el, [x, y]) => {
          const at = new DOMPoint(x * 12, y * 12);
          const { x: left, y: top } = at.matrixTransform((el as SVGSVGElement).getScreenCTM()!);
          return [left, top] as const;
        }, feet);
      await page.mouse.move(...(await on(from)));
      await page.mouse.down();
      await page.mouse.move(...(await on(to)), { steps: 5 });
      await page.mouse.up();
    };
    // The bottom right corner, 2 feet to the right and 1 foot down.
    await drag([4, 8], [6, 9]);
    await expect(width).toHaveValue('6');
    await expect(depth).toHaveValue('4');
    await expect(closet).toHaveAccessibleName(/0 feet from the left, 5 feet from the top/);
    // The top right corner far to the left: it stops at the shelf, and the bottom stays.
    await drag([6, 5], [0, 4]);
    await expect(width).toHaveValue('3');
    await expect(depth).toHaveValue('5');
    await expect(closet).toHaveAccessibleName(/0 feet from the left, 4 feet from the top/);

    await width.fill('4.5');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Save map' }).click();
    await expect(page.getByText('Seen from above, to scale.')).toBeVisible();
    const { data } = await db
      .from('locations')
      .select('map_x, map_y, map_width, map_depth')
      .eq('id', area.id)
      .single();
    expect(data).toEqual({ map_x: 0, map_y: 48, map_width: 54, map_depth: 60 });
  } finally {
    await db.from('locations').delete().eq('parent_id', area.id);
    await db.from('locations').delete().eq('id', area.id);
    await db.from('locations').delete().eq('id', floor.id);
  }
});
