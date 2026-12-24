import { randomUUID } from 'node:crypto';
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
const NELSON = '10000000-0000-4000-a000-000000000002';

test.use({ storageState: STAFF_STATE });

test('the map goes from the site to a locker to a bin, and to the thing in it', async ({
  page,
}) => {
  await page.goto(`/admin/map?place=${NELSON}`);
  const map = page.getByRole('group', { name: 'Map of Nelson unit' });
  await expect(map.getByRole('link', { name: /^O-2, in use/ })).toBeVisible();
  await map.getByRole('link', { name: /^Locker B/ }).click();
  const locker = page.getByRole('group', { name: 'Map of Locker B' });
  await locker.getByRole('link', { name: 'B-21, in use' }).click();
  const panel = page.getByRole('region', { name: 'B-21' });
  await expect(panel.getByText('In B3')).toBeVisible();
  await panel.getByRole('link', { name: 'Stand mixer' }).click();
  await page.getByRole('link', { name: 'Show on the map' }).click();
  await expect(page.getByRole('region', { name: 'B-21' })).toBeVisible();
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
    await page.getByRole('button', { name: 'Save map' }).click();
    await expect(page.getByText('Seen from above, to scale.')).toBeVisible();

    const { data } = await db
      .from('locations')
      .select('name, map_x, map_y, map_width, map_depth')
      .eq('parent_id', locker.id)
      .order('name');
    expect(data).toEqual([
      { name: 'M1', map_x: 6, map_y: 36, map_width: 48, map_depth: 18 },
      { name: 'M2', map_x: 102, map_y: 0, map_width: 18, map_depth: 48 },
    ]);
  } finally {
    await db.from('locations').delete().eq('parent_id', locker.id);
    await db.from('locations').delete().eq('id', locker.id);
  }
});
