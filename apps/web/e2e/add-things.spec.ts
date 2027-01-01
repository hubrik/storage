import { execSync } from 'node:child_process';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { createStorageClient, galleryPhotos, listItemsAtHome, listOwnPlaces } from '@storage/api';
import { signIn } from './auth';
import { pickPlace } from './pick-place';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });

async function expectAccessible(page: Page) {
  await expect(page).toHaveTitle('Add things · STOR.IST');
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
}

const FIRST_VISIT = { timeout: 20_000 };
const photo = (name: string) => ({
  name,
  mimeType: 'image/png',
  buffer: PNG.sync.write(new PNG({ width: 300, height: 200 })),
});

async function make(name: string) {
  const email = `${name.toLowerCase()}-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: `${name} Attic` },
  });
  expect(made.error).toBeNull();
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  return { email, db, id: made.data.user!.id, svc };
}

test('someone new adds their first things on the website, and then more in a new bin', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { email, db, id } = await make('Noor');
  await signIn(page, email, '/stuff');
  await page.getByRole('link', { name: 'Add things' }).click();
  await expect(page.getByRole('heading', { name: 'Add things', level: 1 })).toBeVisible(
    FIRST_VISIT,
  );
  await page.getByRole('button', { name: 'No thanks' }).click();
  await expectAccessible(page);

  // One with a photo and one without. Enter goes on to the next.
  await page.getByLabel('Photos of your things').setInputFiles(photo('tent.png'));
  const names = page.getByLabel('Name of the thing');
  await expect(names).toHaveCount(1);
  await names.first().fill('Tent');
  await names.first().press('Enter');
  await expect(names).toHaveCount(2);
  await expect(names.last()).toBeFocused();
  await page.getByRole('button', { name: 'Save 2 things' }).click();
  await expect(page.getByText('Give each thing a name, or take it off the list.')).toBeVisible();
  await names.last().fill('Camping stove');

  // The first place is made on the way.
  await expect(page.getByLabel('Name of the place')).toHaveValue('Home');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save 2 things' }).click();
  await expect(page.getByRole('heading', { name: 'Saved. 2 things are in Home now.' })).toBeFocused(
    FIRST_VISIT,
  );
  await expectAccessible(page);
  const things = await listItemsAtHome(db, id);
  expect(things.map((t) => t.title).sort()).toEqual(['Camping stove', 'Tent']);
  expect(galleryPhotos(things.find((t) => t.title === 'Tent')!)).toHaveLength(1);

  // More, in a bin that is not there yet.
  await page.getByRole('button', { name: 'Type a name' }).click();
  await names.fill('Sleeping bag');
  await page.getByRole('button', { name: 'Put them in a new place' }).click();
  await page.getByLabel('What is it?').selectOption('Bin');
  await expect(page.getByLabel('Its name')).toHaveValue('Bin 1');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save 1 thing' }).click();
  await expect(
    page.getByRole('heading', { name: 'Saved. 1 thing is in Bin 1 now.' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Open Bin 1' }).click();
  await expect(page.getByText('Sleeping bag')).toBeVisible(FIRST_VISIT);

  // From the page of a place, that place is chosen already. Another can be picked.
  await page.getByRole('link', { name: 'Add things' }).click();
  await page.getByRole('button', { name: 'Type a name' }).click(FIRST_VISIT);
  await names.fill('Lantern');
  await expect(page.getByRole('button', { name: /^Choose a place .*Bin 1/ })).toBeVisible();
  await pickPlace(page, page, 'Choose a place', 'Home');
  await page.getByRole('button', { name: 'Save 1 thing' }).click();
  await expect(page.getByRole('heading', { name: 'Saved. 1 thing is in Home now.' })).toBeVisible();
  expect((await listOwnPlaces(db, id)).map((p) => p.name).sort()).toEqual(['Bin 1', 'Home']);
});

test('names fill in from the photos after a yes to AI, and the free list can be full', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const { email, id, svc } = await make('Ida');
  let asked = 0;
  await page.route('**/functions/v1/list-pickup-photo', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.continue();
    asked += 1;
    if (asked === 2)
      return route.fulfill({
        status: 400,
        json: { error: 'This photo could not be read.' },
        headers: { 'access-control-allow-origin': '*' },
      });
    await route.fulfill({
      json: {
        things: [{ title: 'Red lamp', size: 'small', sure: true, booked_id: null, box: null }],
      },
      headers: { 'access-control-allow-origin': '*' },
    });
  });
  await signIn(page, email, '/stuff/add');
  // Photos that were there before the answer get their names too.
  await page.getByLabel('Photos of your things').setInputFiles(photo('a.png'));
  const names = page.getByLabel('Name of the thing');
  await expect(names).toHaveCount(1, FIRST_VISIT);
  await page.getByRole('button', { name: 'Yes, use AI' }).click();
  await expect(names.first()).toHaveValue('Red lamp', FIRST_VISIT);
  await page.getByLabel('Photos of your things').setInputFiles([photo('b.png')]);
  await expect(names).toHaveCount(2);
  await expect(page.getByText('This photo could not be read.')).toBeVisible();
  await expect(names.last()).toHaveAttribute('placeholder', 'Type its name');
  await names.last().fill('Blue lamp');

  // Too many for the free plan.
  for (let i = 0; i < 49; i += 1) {
    await names.last().press('Enter');
    await names.last().fill(`Book ${i + 1}`);
  }
  await expect(page.getByText(/^Only 50 more fit on the free plan\. Take 1 off/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save 51 things' })).toBeDisabled();
  await page.getByRole('button', { name: 'Take Book 49 off the list' }).click();
  await page.getByRole('button', { name: 'Save 50 things' }).click();
  await expect(
    page.getByRole('heading', { name: 'Saved. 50 things are in Home now.' }),
  ).toBeVisible(FIRST_VISIT);
  const { count } = await svc
    .from('items')
    .select('id', { count: 'exact', head: true })
    .eq('owner_id', id);
  expect(count).toBe(50);
});
