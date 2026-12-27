// What is above what at home: the order of the floors, and the levels of a shelf.
/// <reference types="node" />
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

import { expect, test, type Page } from '@playwright/test';
import {
  acceptAgreement,
  addOwnPlace,
  createStorageClient,
  getLegalDocument,
  saveMap,
  saveShelf,
} from '@storage/api';
import type { MapKind } from '@storage/core';
import { axe, signInWithCode, smallTargets } from './helpers';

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
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);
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
  const bins: string[] = [];
  for (let i = 1; i <= 5; i++) bins.push(await add('bin', `Bin ${i}`, shelf));
  await saveShelf(db, {
    shelfId: shelf,
    levels: 3,
    slots: 2,
    bins: bins.map((id, i) => ({ id, level: 1 + Math.floor(i / 2), slot: 1 + (i % 2) })),
  });
  return { db, email, home, basement, crawlspace, shelf };
}

test.use({ storageState: { cookies: [], origins: [] } });

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
const heading = (page: Page, name: string) =>
  page.getByRole('heading', { name, exact: true }).filter({ visible: true });

test('floors go from the top down, and a shelf shows its levels', async ({ page }) => {
  const { db, email, home, basement, crawlspace, shelf } = await house('Fay');
  await signInWithCode(page, email);

  // The first page has the floors and areas, without a tap.
  await page.getByRole('tab', { name: 'Places' }).click();
  const places = button(page, /^(House|Basement|Main floor|Crawlspace|Den|Carport)/);
  await expect(places).toHaveText([
    /^House/,
    /^Basement/,
    /^Crawlspace/,
    /^Main floor/,
    /^Den/,
    /^Carport/,
  ]);
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // The basement was added last, so it is on top. It goes down.
  await page.goto(`/places/${basement}`);
  await button(page, 'Change or Move').click();
  await expect(button(page, 'Move it up a floor')).toHaveCount(0);
  await button(page, 'Move it down a floor').click();
  await expect(page.getByText('Basement is one floor lower now.')).toBeVisible();

  await page.goto('/places');
  await button(page, 'Full list').click();
  await expect(button(page, /^(Floor|Bin)/)).toHaveText([
    /^FloorMain floor/,
    /^FloorBasement/,
    /^Bin · level 3Bin 5/,
    /^Bin · level 2Bin 3/,
    /^Bin · level 2Bin 4/,
    /^Bin · level 1Bin 1/,
    /^Bin · level 1Bin 2/,
  ]);
  expect(await axe(page)).toEqual([]);

  // The shelf from the front: bin 5 is above bin 3, which is above bin 1.
  await page.goto(`/places/${shelf}`);
  const tops = await Promise.all(
    ['Bin 5, level 3', 'Bin 3, level 2', 'Bin 1, level 1'].map(async (name) => {
      const box = await button(page, new RegExp(`^${name}`)).boundingBox();
      return box!.y;
    }),
  ).catch(() => []);
  expect(tops).toHaveLength(3);
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // On the left wall the top of the map is on your right, so bin 2 comes before bin 1.
  const left = async (name: string) =>
    (await button(page, new RegExp(`^${name}, level 1`)).boundingBox())!.x;
  expect(await left('Bin 1')).toBeLessThan(await left('Bin 2'));
  await saveMap(db, {
    roomId: crawlspace,
    width: 360,
    depth: 264,
    door: null,
    cutouts: [],
    places: [{ id: shelf, x: 0, y: 0, width: 48, depth: 120 }],
  });
  await page.goto(`/places/${shelf}`);
  expect(await left('Bin 2')).toBeLessThan(await left('Bin 1'));
  await button(page, /^Bin 5, level 3/).click();
  await expect(heading(page, 'Bin 5')).toBeVisible();
  await expect(page.getByText(/Level 3 · Empty/)).toBeVisible();

  // The map of the house has both floors, and what is on neither.
  await page.goto(`/places/map?id=${home}`);
  await expect(page.getByLabel('Map of Main floor')).toBeVisible();
  await expect(page.getByLabel('Map of Basement')).toBeVisible();
  await expect(heading(page, 'Not on a floor')).toBeVisible();
  expect(await axe(page)).toEqual([]);
});

test('an area becomes a floor with everything in it, and back', async ({ page }) => {
  const { email, home, crawlspace } = await house('Flo');
  await signInWithCode(page, email);

  await page.goto(`/places/${crawlspace}`);
  await button(page, 'Change or Move').click();
  await button(page, 'Change it to a floor').click();
  await expect(page.getByText(/^Crawlspace is a floor now, with everything in it/)).toBeVisible();
  await expect(button(page, /^Shelf A/)).toBeVisible();
  await expect(button(page, 'Add a shelf')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  await page.goto(`/places/map?id=${home}`);
  await expect(page.getByLabel('Map of Crawlspace')).toBeVisible();

  await page.goto(`/places/${crawlspace}`);
  await button(page, 'Change or Move').click();
  await button(page, 'Change it to an area').click();
  await expect(page.getByText('Crawlspace is an area now, with everything in it.')).toBeVisible();
  await expect(button(page, /^Shelf A/)).toBeVisible();
});
