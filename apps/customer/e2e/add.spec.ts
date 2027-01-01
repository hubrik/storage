/// <reference types="node" />
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, type Locator, test, type Page } from '@playwright/test';
import {
  acceptAgreement,
  addOwnPlace,
  answerTeamInvitation,
  createStorageClient,
  getLegalDocument,
  inviteToTeam,
  listLabels,
  listTeamsIAmOn,
  makeOwnLabels,
} from '@storage/api';
import { axe, onTop, openFromMenu, signInWithCode, smallTargets } from './helpers';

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

async function newCustomer(name: string, ownPlaces: boolean) {
  const email = `add-${randomUUID()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: name },
  });
  expect(made.error).toBeNull();
  await svc
    .from('profiles')
    .update({ onboarded_at: new Date().toISOString(), own_places: ownPlaces })
    .eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);
  return email;
}

test('the camera tab guides someone from their first place to a thing in it', async ({ page }) => {
  await signInWithCode(page, await newCustomer('Robin Attic', true));
  await expect(page.getByRole('heading', { name: 'My stuff', exact: true })).toBeVisible();

  // The camera is the middle one of five.
  const tabs = page.getByRole('tab');
  await expect(tabs).toHaveCount(5);
  await expect(tabs.nth(1)).toHaveAccessibleName('Places');
  await expect(tabs.nth(2)).toHaveAccessibleName('Camera');
  await expect(tabs.nth(3)).toHaveAccessibleName('Money');
  await tabs.nth(2).click();
  // The things come first.
  await expect(heading(page, 'Camera')).toBeVisible();
  await expect(button(page, 'Choose photos from this phone')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, 'Type one without a photo').click();
  await button(page, 'Choose where it goes').click();
  await expect(page.getByText('Give each thing a name, or take it off the list.')).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('Floor lamp');
  await button(page, 'Choose where it goes').click();
  await expect(heading(page, 'Where will it go?')).toBeVisible();
  await expect(button(page, /^In STOR.IST storage/)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // Back to the list, which is still there, also after a look at another tab.
  await button(page, 'Back to the list').click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Floor lamp');
  await tabs.nth(4).click();
  await tabs.nth(2).click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Floor lamp');
  await button(page, 'Choose where it goes').click();

  // No place yet: the first one is made here, and it goes in.
  await button(page, 'Home').click();
  await button(page, 'Add the place').click();
  await expect(heading(page, 'To do')).toBeVisible();
  await expect(page.getByText(/^Saved\. 1 thing is in Home now\./)).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Floor lamp' })).toBeVisible();

  // The next time the list is empty, and there is a place to pick.
  await page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).click();
  await expect(heading(page, 'Camera')).toBeVisible();
  await expect(page.getByLabel('Name', { exact: true })).toHaveCount(0);
  for (const name of ['Kettle', 'Toaster']) {
    await button(page, 'Type one without a photo').click();
    await page.getByLabel('Name', { exact: true }).first().fill(name);
  }
  // The list and its button are above the camera and the other ways to add.
  const topOf = async (thing: Locator) => (await thing.boundingBox())!.y;
  const addMore = await topOf(heading(page, 'Add more things'));
  expect(await topOf(heading(page, 'On the list (2)'))).toBeLessThan(addMore);
  expect(await topOf(button(page, 'Choose where all 2 go'))).toBeLessThan(addMore);
  await button(page, 'Choose where all 2 go').click();
  await expect(heading(page, 'Where will these 2 go?')).toBeVisible();
  await expect(button(page, 'Scan the label on a bin')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, /^Home/).click();
  await expect(heading(page, 'To do')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Kettle' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Toaster' })).toBeVisible();
});

test('scanning a bin puts the list in it', async ({ page }) => {
  const email = await newCustomer('Billie Bin', true);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  const labels = await listLabels(db, { batchId: await makeOwnLabels(db, 1) });
  const code = labels[0]!.code;
  const [home, bin] = [randomUUID(), randomUUID()];
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnPlace(db, { id: bin, kind: 'bin', name: 'Bin 1', parentId: home, labelCode: code });

  await signInWithCode(page, email);
  await page.getByRole('tab', { name: 'Camera' }).click();
  await button(page, 'Type one without a photo').click();
  await page.getByLabel('Name', { exact: true }).fill('Kettle');
  await button(page, 'Choose where it goes').click();
  await button(page, 'Scan the label on a bin').click();
  await button(page, 'Type the code instead').click();
  await page.getByLabel('Code on the label').fill(code);
  await button(page, 'Use this code').click();
  await expect(heading(page, 'Bin 1')).toBeVisible();
  await expect(
    page
      .getByText(/^1 thing/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
});

test('a list for our storage goes on the pickup, with its photo', async ({ page }) => {
  const email = await newCustomer('Pat Pickup', true);
  await signInWithCode(page, email);
  await page.getByRole('tab', { name: 'Camera' }).click();
  const choosing = page.waitForEvent('filechooser');
  await button(page, 'Choose photos from this phone').click();
  await (
    await choosing
  ).setFiles({ name: 'skis.png', mimeType: 'image/png', buffer: await page.screenshot() });
  await page.getByLabel('Name', { exact: true }).fill('Skis');
  await button(page, 'Type one without a photo').click();
  await page.getByLabel('Name', { exact: true }).first().fill('Camp stove');
  await button(page, 'Choose where all 2 go').click();
  await button(page, /^In STOR.IST storage/).click();

  await expect(heading(page, 'Book a pickup')).toBeVisible();
  await expect(button(page, 'Remove Skis')).toBeVisible();
  await button(page, 'Remove Camp stove').click();
  await page.getByLabel('Street address').fill('12 Baker St, Nelson');
  await page.getByRole('radio').filter({ visible: true }).first().click();
  await button(page, 'Book pickup of 1 thing').click();
  await expect(heading(page, 'Your pickup')).toBeVisible();
  await expect(page.getByLabel('Photo of Skis')).toBeVisible();

  // What stayed off the pickup is still on the list, for another place.
  await button(page, 'Back').click();
  await expect(heading(page, 'Camera')).toBeVisible();
  await expect(page.getByLabel('Name', { exact: true })).toHaveCount(1);
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Camp stove');
  await button(page, 'Choose where it goes').click();
  await expect(button(page, /Show the driver these at the door/)).toBeVisible();
});

test('many photos show that they are on their way, until each has its name', async ({ page }) => {
  const email = await newCustomer('Mina Many', true);
  await client(status.SECRET_KEY)
    .from('profiles')
    .update({ ai_answered_at: new Date().toISOString(), ai_allowed: true })
    .eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  const [home, bin] = [randomUUID(), randomUUID()];
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnPlace(db, { id: bin, kind: 'bin', name: 'Box', parentId: home });
  // The names wait until the test has looked.
  let name = () => {};
  const looked = new Promise<void>((done) => (name = done));
  await page.route('**/functions/v1/list-pickup-photo', async (route) => {
    await looked;
    await route.fulfill({ json: { things: [], message: 'x' } });
  });
  await signInWithCode(page, email);
  await expect(heading(page, 'My stuff')).toBeVisible();
  await page.goto(`/places/${bin}`);
  await button(page, 'Add things').click();
  await expect(heading(page, 'Add to Box')).toBeVisible();

  // From the moment the phone is asked, also while nothing came yet.
  const choosing = page.waitForEvent('filechooser');
  await button(page, 'Choose photos from phone').click();
  const files = await choosing;
  await expect(page.getByText('Getting your photos…')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  const buffer = await page.screenshot();
  await files.setFiles(
    [1, 2, 3, 4, 5].map((n) => ({ name: `${n}.png`, mimeType: 'image/png', buffer })),
  );
  await expect(page.getByText(/^Adding photo \d of 5…$/)).toBeVisible();
  await expect(page.getByText('Finding the names of 5 things…')).toBeVisible();
  await expect(heading(page, 'On the list (5)')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  name();
  await expect(page.getByText(/^Finding the name/)).toHaveCount(0);

  // And while the photos are sent.
  for (const [i, field] of (await page.getByLabel('Name', { exact: true }).all()).entries())
    await field.fill(`Cable ${i + 1}`);
  await button(page, 'Put all 5 in Box').click();
  await expect(page.getByText(/^Saving photo \d of 5…$/)).toBeVisible();
  await expect(heading(page, 'Box')).toBeVisible();
});

test('without places of their own, the camera leads to a pickup', async ({ page }) => {
  await signInWithCode(page, await newCustomer('Kim Condo', false));
  await page.getByRole('tab', { name: 'Camera' }).click();
  await expect(heading(page, 'We pick it up')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await onTop(button(page, 'Book a pickup'));
  await expect(heading(page, 'Book a pickup')).toBeVisible();
});

test('someone on a team can add things for the one whose team it is', async ({ page }) => {
  const [owner, helper] = [
    await newCustomer('Robin Attic', true),
    await newCustomer('Sam Helper', true),
  ];
  const [db, theirs] = [client(status.PUBLISHABLE_KEY), client(status.PUBLISHABLE_KEY)];
  await db.auth.signInWithPassword({ email: owner, password: 'password123' });
  await theirs.auth.signInWithPassword({ email: helper, password: 'password123' });
  const home = randomUUID();
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await inviteToTeam(db, helper, { role: 'manage', spaceIds: null });
  await answerTeamInvitation(theirs, (await listTeamsIAmOn(theirs))[0]!.id, true);

  await signInWithCode(page, helper);
  await page.getByRole('tab', { name: 'Camera' }).click();
  await expect(heading(page, 'Camera')).toBeVisible();
  await button(page, 'Robin Attic').last().click();
  await expect(button(page, 'Robin Attic').last()).toHaveAttribute('aria-pressed', 'true');
  // The list, and not only a pickup.
  await expect(heading(page, 'Camera')).toBeVisible();
  await expect(heading(page, 'We pick it up')).toHaveCount(0);
  await button(page, 'Type one without a photo').click();
  await page.getByLabel('Name', { exact: true }).fill('Floor lamp');
  await button(page, 'Choose where it goes').click();
  await expect(heading(page, 'At Robin’s own place')).toBeVisible();
  await button(page, /^Home/).click();
  await expect(heading(page, 'To do')).toBeVisible();
  const { data } = await db.from('items').select('title, location_id');
  expect(data).toEqual([{ title: 'Floor lamp', location_id: home }]);
});

test('the menu slides in, opens everything and closes', async ({ page }) => {
  await signInWithCode(page, await newCustomer('Noor Menu', true));
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await button(page, 'Menu').click();
  await expect(menu.getByText('Noor Menu')).toBeVisible();
  await expect(menu.getByRole('button').filter({ hasText: /./ })).toHaveText([
    'My stuff',
    'My places',
    'Camera',
    'Transfer',
    'Money',
    'Shop',
    'Account',
    'Your team',
    'Send us feedback',
    'Sign out',
  ]);
  await expect(menu.getByRole('button', { name: 'Sign out' })).toBeInViewport({ ratio: 1 });
  // Once it has finished sliding in.
  await page.waitForTimeout(400);
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await menu.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(menu).toHaveCount(0);

  await openFromMenu(page, 'Money');
  await expect(heading(page, 'Money')).toBeVisible();
  await openFromMenu(page, 'Account');
  await expect(heading(page, 'Account')).toBeVisible();
  await openFromMenu(page, 'My places');
  await expect(heading(page, 'My places')).toBeVisible();
  await page.getByRole('tab', { name: 'Money' }).click();
  await expect(heading(page, 'Money')).toBeVisible();
  await openFromMenu(page, 'Transfer');
  await expect(heading(page, 'Transfer')).toBeVisible();
  await openFromMenu(page, 'Sign out');
  await expect(button(page, 'Send me a code')).toBeVisible();
});
