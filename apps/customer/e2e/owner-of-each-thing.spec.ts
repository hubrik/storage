/// <reference types="node" />
// Whose a thing is, apart from where it is: from the team to one person, and back.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  acceptAgreement,
  addOwnPlace,
  addOwnThings,
  answerTeamInvitation,
  createStorageClient,
  getLegalDocument,
  inviteToTeam,
  listLabels,
  listTeamsIAmOn,
  makeOwnLabels,
  nameTeam,
  shareOwnPlace,
} from '@storage/api';
import { axe, openFromMenu, openPart, part, signInWithCode, smallTargets } from './helpers';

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
const seen = (page: Page, text: string | RegExp) =>
  expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();

async function make(name: string) {
  const email = `${name.toLowerCase()}-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const { error } = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: `${name} Miller` },
  });
  expect(error).toBeNull();
  await svc.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('email', email);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);
  return { email, db };
}

test('a thing goes from the team to one person and back, and stays where it is', async ({
  page,
  browser,
}) => {
  const [robin, sam] = [await make('Robin'), await make('Sam')];
  const [home, office, kayak] = [randomUUID(), randomUUID(), randomUUID()];
  await addOwnPlace(robin.db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnPlace(robin.db, { id: office, kind: 'locker', name: 'Office', parentId: home });
  await addOwnThings(robin.db, home, [{ id: kayak, title: 'Kayak', size: 'large' }]);
  await nameTeam(robin.db, 'The Millers');
  await shareOwnPlace(robin.db, home, true);
  await shareOwnPlace(robin.db, office, false);
  await inviteToTeam(robin.db, sam.email, { role: 'manage', spaceIds: [] });
  await answerTeamInvitation(sam.db, (await listTeamsIAmOn(sam.db))[0]!.id, true);

  // Robin gives the team's kayak to Sam.
  await signInWithCode(page, robin.email);
  await page.goto(`/item/${kayak}`);
  await seen(page, 'It belongs to The Millers.');
  await expect(button(page, 'Make it mine')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, 'Give it to Sam Miller').click();
  await seen(page, /^Only Sam can change or sell it then/);
  expect(await axe(page)).toEqual([]);
  await button(page, 'Yes, give it').click();

  // It is in the shared home still, where Robin can move it but no more than that.
  await seen(page, /^This belongs to Sam Miller\./);
  await expect(page.getByText('Whose it is')).toHaveCount(0);
  await expect(button(page, 'Delete it')).toHaveCount(0);
  await expect(button(page, 'Move it')).toBeVisible();
  expect(await axe(page)).toEqual([]);

  // Sam sees whose it is, and adds something of their own there.
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    viewport: { width: 390, height: 844 },
  });
  const other = await context.newPage();
  await signInWithCode(other, sam.email);
  await other.getByRole('tab', { name: 'Places' }).click();
  // Sam has the kayak now, so their own things come first. The tab before has the same buttons, so wait
  // until this one is drawn.
  await expect(
    other.getByRole('heading', { name: 'My places' }).filter({ visible: true }),
  ).toBeVisible();
  await button(other, 'The Millers').last().click();
  await button(other, /^Home/).click();
  await expect(button(other, /Kayak.*Yours/)).toBeVisible();
  await button(other, 'Add things').click();
  await other.getByRole('radio', { name: /^Mine/ }).filter({ visible: true }).click();
  await button(other, 'Add item without a photo').click();
  await other.getByLabel('Name').filter({ visible: true }).fill('Guitar');
  expect(await axe(other)).toEqual([]);
  await button(other, 'Put it in Home').click();
  await expect
    .poll(async () => (await sam.db.from('items').select('title').eq('shared', false)).data?.length)
    .toBe(2);

  // Sam gives the kayak back, and cannot take it again.
  await other.goto(`/item/${kayak}`);
  await seen(other, 'It is yours.');
  await button(other, 'Give it to The Millers').click();
  await button(other, 'Yes, give it').click();
  await seen(other, 'It belongs to The Millers.');
  await expect(button(other, /^(Give it to|Make it mine)/)).toHaveCount(0);
  await expect(button(other, 'Delete it')).toBeVisible();

  // Robin sees whose the guitar is.
  await page.goto(`/places/${home}`);
  await expect(button(page, /Guitar.*Belongs to Sam Miller/)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await context.close();
});

test('one list shows their own things, the team’s, and all that is in its spaces', async ({
  page,
}) => {
  const [robin, sam] = [await make('Robin'), await make('Sam')];
  const [home, office, tent, drill, guitar, safe] = Array.from({ length: 6 }, () => randomUUID());
  await addOwnPlace(robin.db, { id: home!, kind: 'site', name: 'Home', parentId: null });
  await addOwnPlace(robin.db, { id: office!, kind: 'locker', name: 'Office', parentId: home! });
  await nameTeam(robin.db, 'The Millers');
  await shareOwnPlace(robin.db, home!, true);
  await shareOwnPlace(robin.db, office!, false);
  await addOwnThings(robin.db, home!, [{ id: tent!, title: 'Tent', size: 'large' }]);
  await addOwnThings(robin.db, home!, [{ id: drill!, title: 'Drill', size: 'small', own: true }]);
  await addOwnThings(robin.db, office!, [{ id: safe!, title: 'Safe', size: 'large' }]);
  await inviteToTeam(robin.db, sam.email, { role: 'manage', spaceIds: [] });
  await answerTeamInvitation(sam.db, (await listTeamsIAmOn(sam.db))[0]!.id, true);
  await addOwnThings(sam.db, home!, [{ id: guitar!, title: 'Guitar', size: 'large', own: true }]);

  await signInWithCode(page, robin.email);
  await expect(button(page, /Guitar.*Belongs to Sam Miller/)).toBeVisible();
  await expect(button(page, /Drill.*Yours/)).toBeVisible();
  await expect(button(page, /Tent/)).toBeVisible();
  // Robin's office is private, and Robin sees it here too.
  await expect(button(page, /Safe.*Yours/)).toBeVisible();
  await expect(
    page.getByRole('group', { name: 'Whose things' }).filter({ visible: true }),
  ).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);

  // Only what the team owns.
  await button(page, 'Filter my stuff').click();
  await button(page, /^The Millers.*1/).click();
  expect(await axe(page)).toEqual([]);
  await button(page, 'Show 1 thing').click();
  await expect(button(page, /Guitar/)).toHaveCount(0);
  await expect(button(page, /Tent/)).toBeVisible();
  // "Clear all" does it at once, without a second button.
  await button(page, 'Filter my stuff, 1 on').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Clear all' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(button(page, 'Filter my stuff')).toBeVisible();
  await expect(button(page, /Guitar/)).toBeVisible();

  // Sam's can be moved around, and is Sam's to delete and give away.
  await button(page, 'Select things').click();
  await page.getByRole('checkbox', { name: /Guitar/ }).click();
  await expect(button(page, 'Delete')).toBeDisabled();
  await expect(button(page, 'Change ownership')).toBeDisabled();
  await expect(button(page, 'Move')).toBeEnabled();
  await seen(page, /What belongs to someone else is only theirs to delete or give away/);

  await page.getByRole('checkbox', { name: /Drill/ }).click();
  await page.getByRole('checkbox', { name: /Tent/ }).click();
  // All three to where Sam can get to: not the office. Only Robin's two can go to our storage.
  await button(page, 'Move').click();
  await seen(page, 'Move 3 things');
  await seen(page, 'Puts 2 things on your pickup list.');
  await seen(page, /There is no other place it can go yet/);
  await button(page, 'Close').click();

  // The team's tent and Robin's drill become Sam's.
  await button(page, 'Change ownership').click();
  await seen(page, 'Who should own 2 things?');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(button(page, /^The Millers.*1 of the 2 can go/)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, /^Sam Miller/).click();
  await seen(page, 'Give Tent to Sam Miller?');
  expect(await axe(page)).toEqual([]);
  await button(page, 'Yes, give it').click();
  await seen(page, 'Tent belongs to Sam Miller now.');
  await expect(button(page, /Tent.*Belongs to Sam Miller/)).toBeVisible();
});

test('someone on a team shares their own things with whoever started it, and stops', async ({
  page,
  browser,
}) => {
  const [robin, sam] = [await make('Robin'), await make('Sam')];
  const [cabin, guitar] = [randomUUID(), randomUUID()];
  await addOwnPlace(sam.db, { id: cabin, kind: 'site', name: 'Cabin', parentId: null });
  await addOwnThings(sam.db, cabin, [{ id: guitar, title: 'Guitar', size: 'large' }]);
  await inviteToTeam(robin.db, sam.email, { role: 'manage', spaceIds: null });
  await answerTeamInvitation(sam.db, (await listTeamsIAmOn(sam.db))[0]!.id, true);

  await signInWithCode(page, sam.email);
  await openFromMenu(page, 'Account');
  await button(page, 'Your team').click();
  await button(page, 'Share my things with Robin').click();
  await seen(page, 'Share your own things with Robin?');
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, 'Robin can only look').click();
  await seen(page, 'You share your own things with Robin.');
  await seen(page, 'Can see everything');
  expect(await axe(page)).toEqual([]);

  // Robin has them in the list, with nothing to say yes to.
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    viewport: { width: 390, height: 844 },
  });
  const other = await context.newPage();
  await signInWithCode(other, robin.email);
  await expect(button(other, /Guitar.*Belongs to Sam Miller/)).toBeVisible();

  await button(page, 'Take off the team').click();
  await button(page, 'Yes, take them off').click();
  await expect(button(page, 'Share my things with Robin')).toBeVisible();
  await context.close();
});

test('one bin in a shared space goes to one person, and back to the team', async ({
  page,
  browser,
}) => {
  const [robin, sam] = [await make('Robin'), await make('Sam')];
  const [home, bin] = [randomUUID(), randomUUID()];
  const [label] = await listLabels(robin.db, { batchId: await makeOwnLabels(robin.db, 1) });
  await addOwnPlace(robin.db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await nameTeam(robin.db, 'The Millers');
  await shareOwnPlace(robin.db, home, true);
  await addOwnPlace(robin.db, {
    id: bin,
    kind: 'bin',
    name: 'Bin 1',
    parentId: home,
    labelCode: label!.code,
  });
  await addOwnThings(robin.db, bin, [{ id: randomUUID(), title: 'Tent', size: 'medium' }]);
  await inviteToTeam(robin.db, sam.email, { role: 'manage', spaceIds: [] });
  await answerTeamInvitation(sam.db, (await listTeamsIAmOn(sam.db))[0]!.id, true);

  await signInWithCode(page, robin.email);
  await page.goto(`/places/${bin}`);
  await openPart(page, 'Whose it is');
  await seen(page, 'It belongs to The Millers.');
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await button(page, 'Give it to Sam Miller').click();
  await seen(page, /^Only the bin changes hands/);
  await button(page, 'Yes, give it').click();
  await seen(page, 'Bin 1 belongs to Sam Miller now.');
  await expect(part(page, 'Whose it is', 'Sam Miller')).toBeVisible();
  // What is in it stays the team's, and says so.
  await expect(button(page, /Tent.*Belongs to The Millers/)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await openPart(page, 'Whose it is');
  await seen(page, 'It belongs to Sam Miller.');

  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    viewport: { width: 390, height: 844 },
  });
  const other = await context.newPage();
  await signInWithCode(other, sam.email);
  await other.goto(`/places/${home}`);
  await button(other, /^Bin 1.*Mine/).click();
  // The home has an "Add things" too: wait until the bin's page is the one in front.
  await expect(part(other, 'Whose it is', 'Mine')).toBeVisible();
  await expect(button(other, 'Add things')).toHaveCount(1);
  // What Sam adds to it is Sam's to begin with.
  await button(other, 'Add things').click();
  await expect(other.getByRole('radio', { name: /^Mine/ })).toBeChecked();
  await other.goto(`/places/${bin}`);
  await openPart(other, 'Whose it is');
  await button(other, 'Give it to The Millers').click();
  await button(other, 'Yes, give it').click();
  await seen(other, 'Bin 1 belongs to The Millers now.');
  await seen(other, 'Whose it is');
  await expect(button(other, /^Whose it is/)).toHaveCount(0);
  await context.close();
});
