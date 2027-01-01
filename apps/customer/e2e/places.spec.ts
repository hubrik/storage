/// <reference types="node" />
import { execSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import {
  acceptAgreement,
  createStorageClient,
  getLegalDocument,
  listLabels,
  makeOwnLabels,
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

test.use({ storageState: { cookies: [], origins: [] } });

/** The screens under the open one stay in the page, hidden. */
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
const heading = (page: Page, name: string) =>
  page.getByRole('heading', { name, exact: true }).filter({ visible: true });
async function goTo(page: Page, name: RegExp, title: string) {
  await button(page, name).click();
  await expect(heading(page, title)).toHaveCount(1);
  // The screen before it has slid away.
  await expect(page.getByRole('heading').filter({ visible: true }).first()).toHaveText(title);
}

/** A photo to choose from the phone. */
async function picture(page: Page) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 600;
    const draw = canvas.getContext('2d')!;
    draw.fillStyle = '#2f6f57';
    draw.fillRect(0, 0, 800, 600);
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  return Buffer.from(base64, 'base64');
}

/** The camera is not there in this browser, so the code is typed, as with a scratched label. */
async function useLabel(page: Page, code: string) {
  await button(page, 'Type the code instead').click();
  await page.getByLabel('Code on the label').fill(code);
  await button(page, 'Use this code').click();
}

test('someone lists what is in their garage, and everything gets a label', async ({ page }) => {
  const email = `alex-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Alex Garage' },
  });
  expect(made.error).toBeNull();
  await svc
    .from('profiles')
    .update({ onboarded_at: new Date().toISOString(), own_places: true })
    .eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);
  const codes = (await listLabels(db, { batchId: await makeOwnLabels(db, 4) })).map((l) => l.code);

  await signInWithCode(page, email);
  // Places has its own tab, so My stuff does not link to it as well.
  await expect(heading(page, 'My stuff')).toBeVisible();
  await expect(button(page, /^My places/)).toHaveCount(0);
  await page.getByRole('tab', { name: 'Places' }).click();
  await expect(button(page, 'Add a place')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // A place, a room, a shelf, and a bin with its label.
  await button(page, 'Add').click();
  await button(page, 'Garage').click();
  await button(page, 'Add the place').click();
  await expect(heading(page, 'Garage')).toBeVisible();

  // The free plan is full, so another place cannot be added.
  await button(page, 'Back').click();
  await expect(button(page, 'Add a place')).toBeDisabled();
  await expect(button(page, 'Add')).toBeDisabled();
  expect(await axe(page)).toEqual([]);
  await goTo(page, /^Garage/, 'Garage');

  await button(page, 'Add an area').click();
  await page.getByLabel('Name of the area').fill('Back room');
  await button(page, 'Add the area').click();
  await expect(page.getByText('Back room is added.')).toBeVisible();
  await expect(page.getByText('The free plan has 1 area.')).toBeVisible();
  await expect(button(page, 'Add an area')).toHaveCount(0);
  await goTo(page, /^Back room/, 'Back room');
  await expect(heading(page, 'Back room')).toBeVisible();
  await button(page, 'Add a locker').click();
  await button(page, 'Add the locker').click();
  await expect(page.getByText('Locker 1 is added.')).toBeVisible();
  await button(page, 'Add a bin').click();
  await button(page, 'Add it with a label').click();
  expect(await axe(page)).toEqual([]);
  await useLabel(page, codes[0]!);
  await expect(page.getByText('Bin 1 is added.')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // The same label cannot go on a second bin. Without one, things can still be put in it.
  await button(page, 'Add a bin').click();
  await button(page, 'Add it with a label').click();
  await useLabel(page, codes[0]!);
  await expect(page.getByText(/already on something else/)).toBeVisible();
  await button(page, 'Add it without a label').click();
  await expect(page.getByText('Bin 2 is added.')).toBeVisible();
  await goTo(page, /^Bin 2/, 'Bin 2');
  await expect(page.getByText(/This bin has no label yet/)).toBeVisible();
  await expect(button(page, 'Add a label')).toBeVisible();
  await expect(button(page, 'Add things')).toBeVisible();
  await button(page, 'Back').click();
  await expect(heading(page, 'Back room')).toHaveCount(1);

  // What the bin looks like, and how big it is.
  await goTo(page, /^Bin 1/, 'Bin 1');
  await expect(button(page, 'Add the size')).toHaveCount(0);
  await button(page, /^Settings of/).click();
  await button(page, 'Add the size').click();
  await page.getByLabel('Width').fill('24');
  await button(page, 'Save the size').click();
  await expect(page.getByText('Type both the width and the depth.')).toBeVisible();
  await page.getByLabel('Depth').fill('18');
  await page.getByLabel('Height').fill('12');
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, 'Save the size').click();
  await expect(page.getByText('24 × 18 × 12 in')).toBeVisible();
  await button(page, /^Settings of/).click();
  await button(page, 'Add a photo').click();
  const picking = page.waitForEvent('filechooser');
  await button(page, 'Choose a photo').click();
  await (
    await picking
  ).setFiles({ name: 'bin.png', mimeType: 'image/png', buffer: await picture(page) });
  await expect(button(page, 'Photo of Bin 1')).toBeVisible({ timeout: 20_000 });
  await button(page, /^Settings of/).click();
  await expect(button(page, 'Change photo')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, 'Close the settings').click();
  await button(page, 'Photo of Bin 1').click();
  await button(page, 'Close the photos').click();

  // Two things in the bin share its label.
  await button(page, 'Add things').click();
  for (const name of ['Extension cord', 'Paint rollers']) {
    await button(page, 'Add item without a photo').click();
    await page.getByLabel('Name', { exact: true }).first().fill(name);
  }
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, 'Put all 2 in Bin 1').click();
  await expect(page.getByText('In it (2)')).toBeVisible();

  // One that is loose in a room can stay there, with a label of its own.
  await button(page, 'Back').click();
  await expect(heading(page, 'Back room')).toHaveCount(1);
  await button(page, 'Add things').click();
  await button(page, 'Add item without a photo').click();
  await page.getByLabel('Name', { exact: true }).last().fill('Ladder');
  await button(page, 'Put it in Back room').click();
  await expect(heading(page, 'Back room')).toHaveCount(1);
  await button(page, /^Ladder/).click();
  await expect(heading(page, 'Ladder')).toBeVisible();
  await button(page, 'Label it').click();
  await button(page, 'Put a label on it').click();
  await useLabel(page, codes[1]!);
  await expect(button(page, 'Give it another label')).toBeVisible();
  // The bin without a label is still to do. The ladder is not.
  await page.goto('/places/to-do');
  await expect(button(page, /^Bin 2/)).toBeVisible();
  await expect(page.getByText('Ladder').filter({ visible: true })).toHaveCount(0);
  expect(await axe(page)).toEqual([]);

  // Scanning finds the ladder. Then it moves into the bin.
  await page.goto('/places/scan');
  await useLabel(page, codes[1]!);
  await expect(heading(page, 'Ladder')).toBeVisible();
  await button(page, 'Price it').click();
  await expect(page.getByLabel('Asking price', { exact: true })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, 'Back').click();
  await button(page, 'Move it').click();
  await button(page, /^Bin 1/).click();
  await expect(page.getByText('It is in Bin 1 now.')).toBeVisible();

  // A blank label starts a new bin on the shelf.
  await page.goto('/places/scan');
  await useLabel(page, codes[2]!);
  await expect(heading(page, 'A new label')).toBeVisible();
  await button(page, 'New').click();
  // The one area and the one place of the free plan are there already.
  await expect(button(page, /^(Area|Place) /)).toHaveCount(0);
  await button(page, /^Bin /).click();
  await button(page, /^Locker 1/).click();
  await button(page, 'Add the bin').click();
  await expect(heading(page, 'Bin 3')).toBeVisible();

  // All of it is in the list of their things, found by name.
  await page.goto('/');
  await expect(button(page, 'All · 3')).toBeVisible();
  await page.getByLabel('Search my stuff').fill('ladder');
  await expect(button(page, /Ladder/)).toBeVisible();

  // Everything at once, each under what it is in. The choice is kept.
  await page.goto('/places');
  await button(page, 'Full list').click();
  await expect(button(page, /^(Place|Area|Locker|Bin) .*(Empty|things)$/)).toHaveText([
    /^PlaceGarage3 things$/,
    /^AreaBack room3 things$/,
    /^LockerLocker 1Empty$/,
    /^BinBin 3Empty$/,
    /^Bin · 24 × 18 × 12 inBin 13 things$/,
    /^BinBin 2No label yetEmpty$/,
  ]);
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await page.reload();
  await button(page, /Bin 3/).click();
  await expect(heading(page, 'Bin 3')).toBeVisible();
  await page.goto('/places');
  await button(page, 'Overview').click();
  await expect(button(page, /Bin 3/)).toHaveCount(0);
  await expect(button(page, /^Back room/)).toContainText('Area · 3 things');

  // The map shows the room, and a full bin cannot be removed.
  await page.goto('/places');
  await goTo(page, /^Garage/, 'Garage');
  await expect(page.getByText('The free plan has 1 area.')).toBeVisible();
  await expect(button(page, 'Add an area')).toHaveCount(0);
  await goTo(page, /^Back room/, 'Back room');
  await button(page, 'Show map').click();
  await expect(page.getByLabel('Map of Back room')).toBeVisible();
  // From the map to the page of what it is a map of: the one they came from, not a second one.
  await button(page, 'Open Back room').click();
  await expect(heading(page, 'Back room')).toHaveCount(1);
  await button(page, 'Show map').click();
  await expect(page.getByLabel('Map of Back room')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await goTo(page, /^Locker 1/, 'Locker 1');

  // Where a shelf is opens the map with it pointed out, and a tap on it goes back to its page.
  await button(page, /^In Back room, Garage/).click();
  await expect(page.getByText(/^Locker 1 is highlighted\./)).toBeVisible();
  const lit = button(page, /^Locker 1/);
  const orange = 'rgb(154, 74, 18)';
  await expect(lit).toHaveCSS('background-color', orange);
  expect(await axe(page)).toEqual([]);
  await lit.click();
  await expect(heading(page, 'Locker 1')).toHaveCount(1);
  // A bin on a shelf is lit up itself in 3D. From above the map shows the shelf.
  await goTo(page, /^Bin 3/, 'Bin 3');
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, /^In Locker 1, Back room, Garage/).click();
  await expect(page.getByText(/^Bin 3 is highlighted, in Locker 1\./)).toBeVisible();
  await expect(button(page, 'Bin 3')).toHaveCSS('background-color', orange);
  await page.getByRole('radio', { name: 'From above' }).click();
  await expect(page.getByText(/^Bin 3 is in Locker 1, which is highlighted\./)).toBeVisible();
  await expect(lit).toHaveCSS('background-color', orange);
});
