/// <reference types="node" />
import { execFileSync, execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  acceptAgreement,
  addOwnPlace,
  addOwnThings,
  createStorageClient,
  getLegalDocument,
} from '@storage/api';
import { axe, signInWithCode, smallTargets } from './helpers';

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

test.use({ storageState: { cookies: [], origins: [] } });

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });

const SORTED: [string, string, string | null][] = [
  ['Climbing harness', 'outdoors', 'climbing'],
  ['Red climbing rope', 'outdoors', 'climbing'],
  ['Set of nut tools', 'outdoors', 'climbing'],
  ['Two-person tent', 'outdoors', 'camping'],
  ['Camping stove', 'outdoors', 'camping'],
  ['Paddle board pump', 'outdoors', 'water'],
  ['Photo albums', 'papers', 'photos'],
];

test('what the AI sorted is grouped, checked with one tap, and taken back', async ({ page }) => {
  const email = `sam-${Date.now()}@storage.test`;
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
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);
  const home = randomUUID();
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnThings(
    db,
    home,
    [...SORTED.map(([title]) => title), 'Black fabric pouch', 'Silver metal chain'].map(
      (title) => ({ id: randomUUID(), title, size: 'small' as const }),
    ),
  );
  const sort = randomUUID();
  sql(`insert into private.sorts (id, owner_id) values ('${sort}', '${owner}');
    ${SORTED.map(
      ([title, category, kind]) =>
        `select private.sort_item(id, '${category}', ${kind ? `'${kind}'` : 'null'}, '${sort}')
         from public.items where owner_id = '${owner}' and title = '${title}';`,
    ).join('\n')}
    update public.items set sort_guesses =
      '[{"category":"clothing","kind":null},{"category":"outdoors","kind":"packs"}]'
      where owner_id = '${owner}' and category is null;
    delete from private.sort_queue q using public.items i
      where i.id = q.item_id and i.owner_id = '${owner}'`);

  await signInWithCode(page, email);
  // Under a heading for each category, and for the kinds of a large one.
  await expect(page.getByRole('heading', { name: 'Camping, water and sports 6' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Climbing 3' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Papers and keepsakes 1' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No category yet 2' })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // A kind shows as a filter once its category is on.
  await button(page, 'Filter my stuff').click();
  await expect(button(page, /^Climbing \(/)).toHaveCount(0);
  await button(page, /^Camping, water and sports \(6\)/).click();
  await button(page, /^Climbing \(3\)/).click();
  await button(page, 'Show 3 things').click();
  await expect(button(page, /Red climbing rope/)).toBeVisible();
  await expect(button(page, /Camping stove/)).toHaveCount(0);
  await button(page, 'Remove filter: Camping, water and sports').click();
  await expect(button(page, /Camping stove/)).toBeVisible();

  await button(page, /^Check these/).click();
  await expect(page.getByText(/could not place these 2/)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  const card = (name: string) => page.getByRole('group', { name, exact: true });
  await card('Black fabric pouch').getByRole('button', { name: 'Clothing and shoes' }).click();
  await expect(card('Black fabric pouch')).toHaveCount(0);
  const chain = card('Silver metal chain');
  await chain.getByRole('button', { name: 'Something else' }).click();
  await chain.getByRole('button', { name: /^Category: / }).click();
  await chain.getByRole('button', { name: 'Bikes', exact: true }).click();
  expect(await axe(page)).toEqual([]);
  await chain.getByRole('button', { name: 'Save' }).click();
  await expect(chain).toHaveCount(0);

  // The rest is taken back; what a person chose stays.
  await expect(page.getByRole('heading', { name: 'The AI sorted 7 things' })).toBeVisible();
  await button(page, 'See what went where').click();
  await expect(page.getByText('Papers and keepsakes · Photos and albums')).toBeVisible();
  await button(page, 'Undo').click();
  expect(await axe(page)).toEqual([]);
  await button(page, 'Yes, undo it').click();
  await expect(page.getByText(/^7 things have no category/)).toHaveCount(0);
  // The undo may still be on its way, so ask the database until it is there.
  await expect
    .poll(async () => {
      const left = await db.from('items').select('title').not('category', 'is', null);
      return left.data?.map((item) => item.title).sort();
    })
    .toEqual(['Black fabric pouch', 'Silver metal chain']);

  // Nothing is sent anywhere while sorting is switched off, so there is no button for it.
  await expect(button(page, 'Sort with AI')).toHaveCount(0);
  await button(page, 'Back').click();
  await expect(page.getByRole('heading', { name: 'No category yet 7' })).toBeVisible();

  // The item page has the kind too. It stays where it is while the places come in: when it moved, a
  // tap on a category could miss.
  let arrive = () => {};
  const held = new Promise<void>((done) => (arrive = done));
  await page.route('**/rpc/places_for_thing', async (route) => {
    await held;
    await route.continue();
  });
  await button(page, /Red climbing rope/).click();
  const category = button(page, /^Category: /);
  await category.waitFor();
  const before = await category.boundingBox();
  const arrived = page.waitForResponse('**/rpc/places_for_thing');
  arrive();
  await (await arrived).finished();
  await page.waitForTimeout(300);
  expect((await category.boundingBox())?.y).toBe(before?.y);
  await category.click();
  await button(page, 'Camping, water and sports').click();
  await button(page, 'Climbing').click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect
    .poll(async () => {
      const rope = await db.from('items').select('kind').eq('title', 'Red climbing rope').single();
      return rope.data?.kind;
    })
    .toBe('climbing');
});
