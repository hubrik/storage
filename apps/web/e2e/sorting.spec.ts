import { execFileSync, execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addOwnPlace, addOwnThings, createStorageClient } from '@storage/api';
import { signIn } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });
/** Sorting itself is tested with the function that does it. Here it has just been. */
const sql = (statement: string) =>
  execFileSync('docker', [
    ...'exec supabase_db_storage psql -U postgres -v ON_ERROR_STOP=1 -c'.split(' '),
    statement,
  ]);

/** The dev server builds a page on its first visit, which can take longer than the usual 5 seconds. */
const FIRST_VISIT = { timeout: 20_000 };

async function expectAccessible(page: Page, title: string) {
  await expect(page).toHaveTitle(`${title} · STOR.IST`);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
}

test('a customer sees what the AI sorted, checks the rest and takes it back', async ({ page }) => {
  test.setTimeout(120_000);
  const email = `sorter-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Sam Sorter' },
  });
  expect(made.error).toBeNull();
  const owner = made.data.user!.id;
  await svc
    .from('profiles')
    .update({ onboarded_at: new Date().toISOString(), own_places: true })
    .eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  const home = randomUUID();
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  const climbing = ['Climbing harness', 'Red climbing rope', 'Set of nut tools'];
  const camping = ['Two-person tent', 'Camping stove', 'Sleeping mat'];
  await addOwnThings(
    db,
    home,
    [...climbing, ...camping, 'Black fabric pouch'].map((title) => ({
      id: randomUUID(),
      title,
      size: 'small' as const,
    })),
  );
  const sort = randomUUID();
  const sorted = (titles: string[], kind: string) =>
    titles
      .map(
        (title) => `select private.sort_item(id, 'outdoors', '${kind}', '${sort}')
          from public.items where owner_id = '${owner}' and title = '${title}';`,
      )
      .join('\n');
  sql(`insert into private.sorts (id, owner_id) values ('${sort}', '${owner}');
    ${sorted(climbing, 'climbing')} ${sorted(camping, 'camping')}
    update public.items set sort_guesses =
      '[{"category":"clothing","kind":null},{"category":"outdoors","kind":"packs"}]'
      where owner_id = '${owner}' and category is null;
    delete from private.sort_queue q using public.items i
      where i.id = q.item_id and i.owner_id = '${owner}'`);

  await signIn(page, email, '/stuff');
  const things = page.getByRole('region', { name: 'Things' });
  await expect(things.getByRole('heading', { name: 'Camping, water and sports 6' })).toBeVisible(
    FIRST_VISIT,
  );
  await expect(things.getByRole('heading', { name: 'Climbing 3' })).toBeVisible();
  await expect(things.getByRole('heading', { name: 'No category yet 1' })).toBeVisible();
  await expectAccessible(page, 'Your stuff');

  // A kind shows as a filter once its category is on, and goes with it.
  await expect(page.getByRole('checkbox', { name: /^Climbing/ })).toHaveCount(0);
  await page.getByRole('checkbox', { name: /^Camping, water and sports/ }).check();
  await page.getByRole('checkbox', { name: /^Climbing/ }).check();
  await expect(things.getByRole('link', { name: 'Red climbing rope' })).toBeVisible();
  await expect(things.getByRole('link', { name: 'Camping stove' })).toHaveCount(0);
  await expect(page).toHaveURL(/kind=outdoors&type=climbing/);
  await page.getByRole('checkbox', { name: /^Camping, water and sports/ }).uncheck();
  await expect(things.getByRole('link', { name: 'Camping stove' })).toBeVisible();

  await page.getByRole('link', { name: /^Check these/ }).click();
  await expect(page.getByRole('heading', { name: 'Check these', level: 1 })).toBeVisible(
    FIRST_VISIT,
  );
  const pouch = page.getByRole('group', { name: 'Black fabric pouch' });
  await pouch.getByRole('button', { name: 'Something else' }).click();
  await expectAccessible(page, 'Sorting with AI');
  await pouch.getByLabel('Category').selectOption('Tools and garden');
  await pouch.getByLabel('Kind').selectOption({ index: 1 });
  await pouch.getByRole('button', { name: 'Save' }).click();
  await expect(pouch).toHaveCount(0);

  await expect(page.getByRole('heading', { name: 'The AI sorted 6 things' })).toBeVisible();
  await page.getByText('See what went where').click();
  await expect(page.getByText('Camping, water and sports · Climbing')).toHaveCount(3);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, undo it' }).click();
  await expect(page.getByRole('heading', { name: 'The AI sorted 6 things' })).toHaveCount(0);
  const { data } = await db.from('items').select('title, kind').not('category', 'is', null);
  expect(data).toMatchObject([{ title: 'Black fabric pouch' }]);
  expect(data![0]!.kind).not.toBeNull();
});

test('staff find things by category, and check what the AI could not place', async ({ page }) => {
  test.setTimeout(120_000);
  sql(`update public.items set sort_guesses = '[{"category":"kitchen","kind":null}]'
    where title = 'Stand mixer' and category is null`);
  try {
    await signIn(page, 'admin@storage.test', '/admin/inventory');
    await page.getByRole('link', { name: /^Check these/ }).click(FIRST_VISIT);
    const mixer = page.getByRole('group', { name: 'Stand mixer' });
    await expect(mixer).toBeVisible(FIRST_VISIT);
    await expectAccessible(page, 'Check these');
    await mixer.getByRole('button', { name: 'Kitchen' }).click();
    await expect(mixer).toHaveCount(0);

    await page.goto('/admin/inventory');
    await page.getByLabel('Category').selectOption({ value: 'kitchen' });
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page).toHaveURL(/category=kitchen/);
    await expect(page.getByRole('link', { name: 'Sea kayak' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Stand mixer' }).click();
    // Changing the kind in the details.
    await expect(page.getByLabel('Category')).toHaveValue('kitchen', FIRST_VISIT);
    await page.getByLabel('Kind').selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Save details' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Kind')).not.toHaveValue('');
  } finally {
    sql(`update public.items set category = null, kind = null, sort_guesses = null, category_by = null
      where title = 'Stand mixer'`);
  }
});
