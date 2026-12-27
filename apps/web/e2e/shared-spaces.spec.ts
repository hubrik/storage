// A space that belongs to the team: named, shared, seen by someone else, and partly taken back.
import { execSync } from 'node:child_process';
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
const FIRST_VISIT = { timeout: 20_000 };

async function expectAccessible(page: Page, title: string) {
  await expect(page).toHaveTitle(`${title} · STOR.IST`);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
}

test('a home is shared with the team, and one area in it stays private', async ({ browser }) => {
  test.setTimeout(150_000);
  const svc = client(status.SECRET_KEY);
  const make = async (name: string) => {
    const email = `${name.toLowerCase()}-${Date.now()}@storage.test`;
    const { error } = await svc.auth.admin.createUser({
      email,
      password: 'password123',
      email_confirm: true,
      user_metadata: { full_name: `${name} Miller` },
    });
    expect(error).toBeNull();
    return email;
  };
  const [robin, sam] = [await make('Robin'), await make('Sam')];
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email: robin, password: 'password123' });
  const [home, garage] = [randomUUID(), randomUUID()];
  await addOwnPlace(db, { id: home, kind: 'site', name: 'Home', parentId: null });
  await addOwnPlace(db, { id: garage, kind: 'locker', name: 'Garage', parentId: home });
  await addOwnThings(db, home, [{ id: randomUUID(), title: 'Kayak', size: 'large' }]);
  await addOwnThings(db, garage, [{ id: randomUUID(), title: 'Ladder', size: 'large' }]);

  // The team gets a name.
  const page = await (await browser.newContext()).newPage();
  await signIn(page, robin, '/account/team');
  await expect(page.getByText('No name yet')).toBeVisible(FIRST_VISIT);
  await page.getByRole('button', { name: 'Give it a name' }).click();
  await page.getByLabel('Name of the team').last().fill('The Millers');
  await page.getByRole('button', { name: 'Save the name' }).click();
  await expect(page.getByRole('button', { name: 'Change the name' })).toBeVisible();
  await expectAccessible(page, 'My team');

  // Home is given to it, with what is in it.
  await page.getByRole('link', { name: 'your places' }).click();
  await page.getByRole('main').getByRole('link', { name: /^Home/ }).click(FIRST_VISIT);
  await page.getByRole('button', { name: 'Make it a shared space' }).click(FIRST_VISIT);
  await expect(page.getByText('It belongs to The Millers then')).toBeVisible();
  await expectAccessible(page, 'Home');
  await page.getByRole('button', { name: 'Yes, share it' }).click();
  await expect(page.getByRole('heading', { name: 'Shared space' })).toBeVisible();
  await expect(page.getByText('Belongs to The Millers, with everything in it.')).toBeVisible();
  await page.getByRole('link', { name: 'Our places' }).click();
  await expect(page.getByRole('heading', { name: 'Our places', level: 1 })).toBeVisible();
  await expectAccessible(page, 'My places');

  // The garage stays Robin's.
  await page.getByRole('link', { name: 'Garage' }).click();
  await page.getByRole('button', { name: 'Make it only mine' }).click(FIRST_VISIT);
  await page.getByRole('button', { name: 'Yes, only mine' }).click();
  await expect(page.getByRole('heading', { name: 'Only yours' })).toBeVisible();

  // Sam is invited to the shared spaces, which is what is chosen to begin with.
  await page.goto('/account/team');
  await expect(page.getByRole('region', { name: 'Shared spaces' })).toContainText('Home');
  await page.getByRole('button', { name: 'Invite someone' }).click();
  await page.getByLabel('Their email').fill(sam);
  await page.getByRole('radio', { name: /^Manage/ }).check();
  await expect(page.getByRole('radio', { name: /^Shared spaces only/ })).toBeChecked();
  await expectAccessible(page, 'My team');
  await page.getByRole('button', { name: 'Send the invitation' }).click();
  await expect(page.getByText('Can manage what the team shares')).toBeVisible();

  const other = await (await browser.newContext()).newPage();
  await signIn(other, sam, '/account/team');
  await expect(other.getByText('Robin Miller invited you to The Millers')).toBeVisible(FIRST_VISIT);
  await other.getByRole('button', { name: 'Join The Millers' }).click();
  await expect(other.getByText('You joined The Millers.')).toBeVisible();
  await expect(other.getByText('You can manage what the team shares')).toBeVisible();

  // It is theirs together, not Robin's.
  await other.goto('/stuff');
  await expect(other.getByRole('heading', { name: 'Our stuff', level: 1 })).toBeVisible(
    FIRST_VISIT,
  );
  await expect(other.getByRole('link', { name: 'The Millers' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(other.getByText('Kayak').first()).toBeVisible();
  await expect(other.getByText('Ladder')).toHaveCount(0);
  await expect(other.getByText(/Robin/)).toHaveCount(0);
  await other.getByRole('link', { name: 'Kayak' }).first().click();
  await expect(other.getByRole('link', { name: 'All our stuff' })).toBeVisible(FIRST_VISIT);
  await expect(other.getByRole('definition').filter({ hasText: 'The Millers' })).toBeVisible();

  // Sam adds to it, and Robin sees that. Sam cannot take it for themselves.
  await other.goto(`/places/${home}`);
  await expect(other.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible(FIRST_VISIT);
  await expect(other.getByRole('button', { name: 'Make it only mine' })).toHaveCount(0);
  await expect(other.getByText('Garage')).toHaveCount(0);
  await other.getByRole('combobox', { name: 'What' }).selectOption('bin');
  await other.getByRole('button', { name: 'Add the bin' }).click();
  await expect(other.getByText('Bin 1 is added.')).toBeVisible();
  await page.goto(`/places?of=team-${(await db.auth.getUser()).data.user!.id}&view=list`);
  await expect(page.getByRole('link', { name: 'Bin 1' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Garage' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Mine' }).click();
  await expect(page.getByRole('link', { name: 'Garage' })).toBeVisible();

  // A place of Sam's own stays Sam's.
  await other.goto('/places');
  await other.getByRole('link', { name: 'Mine' }).click(FIRST_VISIT);
  await other.getByLabel('Name of the place').fill('Cabin');
  await other.getByRole('button', { name: 'Add the place' }).click();
  await expect(other.getByRole('heading', { name: 'Only yours' })).toBeVisible(FIRST_VISIT);
  await page.goto('/places');
  await expect(page.getByText('Cabin')).toHaveCount(0);
});
