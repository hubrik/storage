// Whose a thing is, apart from where it is: from the team to one person, and back.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  addOwnPlace,
  addOwnThings,
  answerTeamInvitation,
  createStorageClient,
  inviteToTeam,
  listLabels,
  listTeamsIAmOn,
  makeOwnLabels,
  nameTeam,
  shareOwnPlace,
} from '@storage/api';
import { signIn } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });
const FIRST_VISIT = { timeout: 20_000 };

async function make(name: string) {
  const email = `${name.toLowerCase()}-${Date.now()}@storage.test`;
  const { error } = await client(status.SECRET_KEY).auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: `${name} Miller` },
  });
  expect(error).toBeNull();
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  return { email, db };
}

async function expectAccessible(page: Page, title: string) {
  await expect(page).toHaveTitle(`${title} · STOR.IST`);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
}

test('a thing goes from the team to one person and back, and stays where it is', async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const [robin, sam] = [await make('Robin'), await make('Sam')];
  const [home, office, kayak, guitar] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  await addOwnPlace(robin.db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnPlace(robin.db, { id: office, kind: 'locker', name: 'Office', parentId: home });
  await addOwnThings(robin.db, home, [{ id: kayak, title: 'Kayak', size: 'large' }]);
  await nameTeam(robin.db, 'The Millers');
  await shareOwnPlace(robin.db, home, true);
  await shareOwnPlace(robin.db, office, false);
  await inviteToTeam(robin.db, sam.email, { role: 'manage', spaceIds: [] });
  await answerTeamInvitation(sam.db, (await listTeamsIAmOn(sam.db))[0]!.id, true);
  await addOwnThings(sam.db, home, [{ id: guitar, title: 'Guitar', size: 'large', own: true }]);

  // Robin gives the team's kayak to Sam.
  const page = await (await browser.newContext()).newPage();
  await signIn(page, robin.email, `/stuff/${kayak}`);
  const whose = page.getByRole('region', { name: 'Whose it is' });
  await expect(whose.getByText('It belongs to The Millers.')).toBeVisible(FIRST_VISIT);
  await expect(whose.getByRole('button', { name: 'Make it mine' })).toBeVisible();
  await expectAccessible(page, 'Kayak');
  await whose.getByRole('button', { name: 'Give it to Sam Miller' }).click();
  await expect(whose.getByText(/^Only Sam can change or sell it then/)).toBeVisible();
  await expectAccessible(page, 'Kayak');
  await whose.getByRole('button', { name: 'Yes, give it' }).click();

  // It is in the shared home still, where Robin can move it but no more than that.
  await expect(page.getByText('This belongs to Sam Miller.')).toBeVisible();
  await expect(whose).toHaveCount(0);
  await expect(page.getByRole('definition').filter({ hasText: 'Sam Miller' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Move Kayak' })).toBeVisible();
  await expect(page.getByText('Only its owner can send it to our storage.')).toBeVisible();
  // Not to the office, where Sam cannot come.
  await expect(page.getByRole('option', { name: /Office/ })).toHaveCount(0);

  // The place says whose each thing is.
  await page.goto(`/places/${home}`);
  await expect(page.getByRole('listitem').filter({ hasText: 'Guitar' })).toContainText(
    'Belongs to Sam Miller',
    FIRST_VISIT,
  );
  // Both are Sam's, so there is nothing here for Robin to send.
  await expect(page.getByRole('button', { name: /on the pickup list/ })).toHaveCount(0);
  await expectAccessible(page, 'Home');

  // Sam has both, and gives the kayak back.
  const other = await (await browser.newContext()).newPage();
  await signIn(other, sam.email, `/places/${home}`);
  await expect(other.getByRole('listitem').filter({ hasText: 'Kayak' })).toContainText(
    'Yours',
    FIRST_VISIT,
  );
  await other.getByRole('link', { name: 'Kayak' }).click();
  const theirs = other.getByRole('region', { name: 'Whose it is' });
  await expect(theirs.getByText('It is yours.')).toBeVisible(FIRST_VISIT);
  await theirs.getByRole('button', { name: 'Give it to The Millers' }).click();
  await theirs.getByRole('button', { name: 'Yes, give it' }).click();
  // Sam manages it for the team, and cannot take it back.
  await expect(theirs.getByText('It belongs to The Millers.')).toBeVisible();
  await expect(theirs.getByRole('button')).toHaveCount(0);
  await expect(other.getByRole('group', { name: 'Move Kayak' })).toBeVisible();

  // Robin makes it theirs. Sam still sees it at home.
  await page.goto(`/stuff/${kayak}`);
  await whose.getByRole('button', { name: 'Make it mine' }).click(FIRST_VISIT);
  await whose.getByRole('button', { name: 'Yes, make it mine' }).click();
  await expect(whose.getByText('It is yours.')).toBeVisible();
  await expect(whose.getByRole('button', { name: 'Give it to The Millers' })).toBeVisible();
  await other.goto(`/places/${home}`);
  await expect(other.getByRole('listitem').filter({ hasText: 'Kayak' })).toContainText(
    'Belongs to Robin Miller',
  );
});

test('the list of a team shows all that is in its spaces, whoever owns it', async ({ page }) => {
  test.setTimeout(90_000);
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

  await signIn(page, robin.email, '/stuff');
  await page.getByRole('link', { name: 'The Millers', exact: true }).click(FIRST_VISIT);
  const things = page.getByRole('region', { name: 'Things' });
  const thing = (name: string) => things.getByRole('listitem').filter({ hasText: name });
  await expect(thing('Guitar')).toContainText('Belongs to Sam Miller', FIRST_VISIT);
  await expect(thing('Drill')).toContainText('Yours');
  await expect(thing('Tent')).not.toContainText(/Belongs|Yours/);
  // The office is Robin's alone.
  await expect(things.getByRole('listitem')).toHaveCount(3);
  await expectAccessible(page, 'My stuff');

  // Only what the team owns, and it stays that way when the page is loaded again.
  await page.getByRole('checkbox', { name: 'The Millers' }).check();
  await expect(things.getByRole('listitem')).toHaveCount(1);
  await expect(page).toHaveURL(/whose=team-/);
  await page.reload();
  await expect(thing('Tent')).toBeVisible();
  await expect(things.getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: 'Clear filters' }).click();

  // From someone else's thing, back to the same list.
  await thing('Guitar').getByRole('link').click();
  await page.getByRole('link', { name: 'All our stuff' }).click(FIRST_VISIT);
  await expect(things.getByRole('listitem')).toHaveCount(3, FIRST_VISIT);

  // Sam sees the same, with their own marked.
  const other = await (await page.context().browser()!.newContext()).newPage();
  await signIn(other, sam.email, '/stuff');
  await other.getByRole('link', { name: 'The Millers', exact: true }).click(FIRST_VISIT);
  const theirs = other.getByRole('region', { name: 'Things' }).getByRole('listitem');
  await expect(theirs.filter({ hasText: 'Guitar' })).toContainText('Yours', FIRST_VISIT);
  await expect(theirs.filter({ hasText: 'Drill' })).toContainText('Belongs to Robin Miller');
  await expect(theirs).toHaveCount(3);
});

test('someone on a team shares their own things with whoever started it, and stops', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const [robin, sam] = [await make('Robin'), await make('Sam')];
  const [cabin, guitar] = [randomUUID(), randomUUID()];
  await addOwnPlace(sam.db, { id: cabin, kind: 'site', name: 'Cabin', parentId: null });
  await addOwnThings(sam.db, cabin, [{ id: guitar, title: 'Guitar', size: 'large' }]);
  await inviteToTeam(robin.db, sam.email, { role: 'manage', spaceIds: null });
  await answerTeamInvitation(sam.db, (await listTeamsIAmOn(sam.db))[0]!.id, true);

  await signIn(page, sam.email, '/account/team');
  await page.getByRole('button', { name: 'Share my things with Robin' }).click(FIRST_VISIT);
  await expect(page.getByText(/^Share your own things with Robin\?/)).toBeVisible();
  await expectAccessible(page, 'My team');
  await page.getByRole('button', { name: 'Robin can only look' }).click();
  await expect(page.getByText('You share your own things with Robin.')).toBeVisible();
  await expect(page.getByRole('list', { name: 'People on my team' })).toContainText(
    'Can see everything',
  );
  await expectAccessible(page, 'My team');

  // Robin has them as a list of its own, with nothing to say yes to.
  const other = await (await browser.newContext()).newPage();
  await signIn(other, robin.email, '/stuff');
  await other.getByRole('link', { name: 'Sam Miller', exact: true }).click(FIRST_VISIT);
  await expect(other.getByRole('heading', { name: 'Sam’s stuff' })).toBeVisible(FIRST_VISIT);
  await expect(other.getByText('Guitar').first()).toBeVisible();

  await page.getByRole('button', { name: 'Take off the team' }).click();
  await page.getByRole('button', { name: 'Yes, take them off' }).click();
  await expect(page.getByRole('button', { name: 'Share my things with Robin' })).toBeVisible();
  await other.goto('/stuff');
  await expect(other.getByRole('link', { name: 'Sam Miller', exact: true })).toHaveCount(0);
});

test('one bin in a shared space goes to one person, and back to the team', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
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

  await signIn(page, robin.email, `/places/${bin}`);
  await expect(page.getByText(/· belongs to The Millers/)).toBeVisible(FIRST_VISIT);
  await page.getByRole('button', { name: 'Give it to Sam Miller' }).click();
  await expect(page.getByText(/^Only the bin changes hands/)).toBeVisible();
  await expectAccessible(page, 'Bin 1');
  await page.getByRole('button', { name: 'Yes, give it' }).click();
  await expect(page.getByText('It belongs to Sam Miller.')).toBeVisible();
  // What is in it stays the team's, and says so.
  await expect(page.getByText('Belongs to The Millers')).toBeVisible();
  await expectAccessible(page, 'Bin 1');

  const other = await (await browser.newContext()).newPage();
  await signIn(other, sam.email, `/places/${home}`);
  await expect(other.getByText(/1 thing · Mine/)).toBeVisible(FIRST_VISIT);
  await other.getByRole('link', { name: 'Bin 1' }).first().click();
  await expect(other.getByText('It is yours.')).toBeVisible(FIRST_VISIT);
  await other.getByRole('button', { name: 'Give it to The Millers' }).click();
  await other.getByRole('button', { name: 'Yes, give it' }).click();
  // It was Sam's to give back, and is not Sam's to take.
  await expect(other.getByText(/· belongs to The Millers/)).toBeVisible();
  await expect(other.getByRole('heading', { name: 'Whose it is' })).toHaveCount(0);
});
