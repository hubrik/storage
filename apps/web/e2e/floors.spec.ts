// What is above what at home: the order of the floors, and the levels of a shelf.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { addOwnPlace, createStorageClient, saveShelf } from '@storage/api';
import type { MapKind } from '@storage/core';
import { signIn } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });

/** A house with three floors, and a shelf with levels in one of its areas. */
async function house(name: string) {
  const email = `${name.toLowerCase()}-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: `${name} House` },
  });
  expect(made.error).toBeNull();
  await svc
    .from('profiles')
    .update({ onboarded_at: new Date().toISOString(), home_unlimited: true })
    .eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  const add = async (kind: MapKind, placeName: string, parentId: string | null) => {
    const id = randomUUID();
    await addOwnPlace(db, { id, kind, name: placeName, parentId });
    return id;
  };
  const home = await add('site', 'House', null);
  const main = await add('floor', 'Main floor', home);
  const basement = await add('floor', 'Basement', home);
  await add('locker', 'Den', main);
  const crawlspace = await add('locker', 'Crawlspace', basement);
  await add('locker', 'Carport', home);
  const shelf = await add('shelf', 'Shelf A', crawlspace);
  const wrong = await add('shelf', 'Coffee box', crawlspace);
  const bins: string[] = [];
  for (let i = 1; i <= 5; i++) bins.push(await add('bin', `Bin ${i}`, shelf));
  await saveShelf(db, {
    shelfId: shelf,
    levels: 3,
    slots: 2,
    bins: bins.map((id, i) => ({ id, level: 1 + Math.floor(i / 2), slot: 1 + (i % 2) })),
  });
  return { email, home, basement, crawlspace, shelf, bins, wrong };
}

test('floors go from the top down, and a shelf shows its levels', async ({ page }) => {
  test.setTimeout(90_000);
  const accessible = async () =>
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
  const { email, home, basement, shelf } = await house('Finn');
  await page.context().clearCookies();
  await signIn(page, email, '/places');

  // The first page has the floors and areas, without a click.
  const card = page.getByRole('listitem').filter({ hasText: /^House/ });
  await expect(card.getByRole('listitem').getByRole('link')).toHaveText([
    'Basement',
    'Crawlspace',
    'Main floor',
    'Den',
    'Carport',
  ]);
  await accessible();

  // The basement was added last, so it is on top. It goes down.
  await page.goto(`/places/${basement}`);
  await expect(page.getByRole('button', { name: 'Move it up a floor' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Move it down a floor' }).click();
  await expect(page.getByRole('button', { name: 'Move it up a floor' })).toBeVisible();

  await page.goto('/places?view=list');
  const tree = page.getByRole('listitem').filter({ hasText: /^Place/ });
  await expect(tree.getByRole('link')).toHaveText([
    'House',
    'Main floor',
    'Den',
    'Basement',
    'Crawlspace',
    'Coffee box',
    'Shelf A',
    'Bin 5',
    'Bin 3',
    'Bin 4',
    'Bin 1',
    'Bin 2',
    'Carport',
  ]);
  await expect(tree.getByText('Level 3')).toBeVisible();
  await accessible();

  await page.goto(`/places/${home}`);
  const floors = page.getByRole('region', { name: 'Floors' });
  await expect(floors.getByRole('heading')).toHaveText(['Main floor', 'Basement']);
  await accessible();
  await page.goto(`/places/${shelf}`);
  await expect(page.getByRole('table', { name: 'Shelf A from the front' })).toBeVisible();
});

test('a shelf made by mistake becomes a bin, and an area', async ({ page }) => {
  test.setTimeout(90_000);
  const { email, shelf, wrong } = await house('Bea');
  await page.context().clearCookies();
  await signIn(page, email, '/places');
  await expect(page.getByRole('link', { name: 'Crawlspace' })).toBeVisible();

  await page.goto(`/places/${wrong}`);
  await expect(page.getByText('Locker · empty')).toBeVisible();
  await page.getByRole('button', { name: 'Change it to a bin' }).click();
  await expect(page.getByText('It is a bin now, with everything in it.')).toBeVisible();
  await expect(page.getByText('Bin · empty')).toBeVisible();
  await expect(page.getByText('This bin has no label yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Change it to an area' }).click();
  await expect(page.getByText('It is an area now, with everything in it.')).toBeVisible();
  await expect(page.getByText('Area · empty')).toBeVisible();
  // Beside the area it was in.
  await expect(page.getByRole('navigation', { name: 'Where this is' })).not.toContainText(
    'Crawlspace',
  );
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);

  // One with bins on it cannot be a bin.
  await page.goto(`/places/${shelf}`);
  await expect(page.getByRole('button', { name: 'Change it to an area' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Change it to a bin' })).toHaveCount(0);
});

test('an area becomes a floor with everything in it, and back', async ({ page }) => {
  test.setTimeout(90_000);
  const { email, home, crawlspace } = await house('Flo');
  await page.context().clearCookies();
  await signIn(page, email, '/places');
  await expect(page.getByRole('link', { name: 'Crawlspace' })).toBeVisible();

  await page.goto(`/places/${crawlspace}`);
  await page.getByRole('button', { name: 'Change it to a floor' }).click();
  await expect(page.getByText('It is a floor now, with everything in it.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Change this floor' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Shelf A' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Move it down a floor' })).toBeVisible();
  // The page is made again after a change, and its title comes in just after the rest.
  await expect(page).toHaveTitle('Crawlspace · STOR.IST');
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);

  await page.goto(`/places/${home}`);
  const floors = page.getByRole('region', { name: 'Floors' });
  await expect(floors.getByRole('heading')).toHaveText(['Crawlspace', 'Basement', 'Main floor']);

  await page.goto(`/places/${crawlspace}`);
  await page.getByRole('button', { name: 'Change it to an area' }).click();
  await expect(page.getByText('It is an area now, with everything in it.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Shelf A' }).first()).toBeVisible();
});

test('the map in 3D, on a place and on My places, with one bin lit up', async ({ page }) => {
  test.setTimeout(120_000);
  const accessible = async () =>
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
  const { email, home, crawlspace, shelf, bins } = await house('Cleo');
  await page.context().clearCookies();
  await signIn(page, email, `/places/${bins[4]}`);

  // From a bin to where it is.
  await page.getByRole('link', { name: 'Show on the map' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Crawlspace' })).toBeVisible();
  await expect(page.getByText('Bin 5 is highlighted, in Shelf A.')).toBeVisible();
  const picture = page.getByRole('group', { name: '3D map of Crawlspace' });
  await expect(picture.getByRole('link', { name: 'Bin 5' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await accessible();

  // Bigger, with what is lit up in sight, and from the next corner.
  const drawing = picture.getByTestId('map-3d');
  const wide = async () => (await drawing.boundingBox())!.width;
  const whole = await wide();
  await picture.getByRole('button', { name: 'Closer to Crawlspace' }).click();
  await expect.poll(wide).toBeGreaterThan(whole * 2);
  await picture.evaluate((el) => el.scrollIntoView());
  await expect(picture.getByRole('link', { name: 'Bin 5' })).toBeInViewport();
  await accessible();
  await picture.getByRole('button', { name: 'Show all of Crawlspace' }).click();
  const lit = drawing.locator('polygon.stroke-sale').first();
  const before = await lit.getAttribute('points');
  await picture.getByRole('button', { name: 'Turn Crawlspace' }).click();
  await expect(lit).not.toHaveAttribute('points', before!);

  await page.getByRole('radio', { name: 'From above' }).check();
  await expect(page.getByText('Bin 5 is in Shelf A, which is highlighted.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Map of Crawlspace', exact: true })).toBeVisible();
  await page.getByRole('radio', { name: '3D' }).check();

  // The block itself opens too, not only its name.
  await drawing.locator('polygon', { hasText: 'Bin 5' }).first().click({ timeout: 10_000 });
  await expect(page).toHaveURL(`/places/${bins[4]}`);
  await page.goto(`/places/${crawlspace}`);
  await picture.getByRole('link', { name: 'Shelf A' }).click();
  await expect(page).toHaveURL(`/places/${shelf}`);

  // The third view on My places. The floors are under each other.
  await page.goto('/places');
  await page.getByRole('navigation', { name: 'View' }).getByRole('link', { name: 'Map' }).click();
  await expect(page.getByRole('group', { name: '3D map of Main floor' })).toBeVisible();
  await expect(page.getByRole('group', { name: '3D map of Basement' })).toBeVisible();
  await expect(page.getByRole('group', { name: '3D map of House' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Which place' })).toHaveCount(0);
  await accessible();

  // On a phone, the page itself does not scroll sideways.
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`/places/${home}`);
  await expect(page.getByRole('group', { name: '3D map of Basement' })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
});
