import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  addMyPhoto,
  addOwnPlace,
  addOwnThings,
  answerTeamInvitation,
  createStorageClient,
  inviteToTeam,
  labelOwn,
  listLabels,
  listMyTeam,
  listTeamsIAmOn,
  makeOwnLabels,
  removeTeamMember,
} from '@storage/api';
import { PNG } from 'pngjs';
import { signIn } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });
async function signedIn(email: string) {
  const db = client(status.PUBLISHABLE_KEY);
  const { error } = await db.auth.signInWithPassword({ email, password: 'password123' });
  expect(error).toBeNull();
  return db;
}

/** `title` is waited for: Next.js can send a page's title a moment after the page itself. */
async function expectAccessible(page: Page, title: string) {
  await expect(page).toHaveTitle(`${title} · STOR.IST`);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
}

/** The dev server builds a page on its first visit, which can take longer than the usual 5 seconds. */
const FIRST_VISIT = { timeout: 20_000 };
const thing = (page: Page, name: string) =>
  page.getByRole('region', { name: 'Things' }).getByRole('link', { name });

test('Maya finds her stored things on the website', async ({ page }) => {
  test.setTimeout(90_000);
  // From the home page, by way of signing in.
  await page.goto('/');
  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible(
    FIRST_VISIT,
  );
  await signIn(page, 'maya@storage.test', '/stuff');
  await expect(page.getByRole('heading', { name: 'My stuff', level: 1 })).toBeVisible(FIRST_VISIT);
  await expect(thing(page, 'Sea kayak')).toBeVisible();
  await expect(thing(page, 'Stand mixer')).toBeVisible();
  // Jordan's.
  await expect(page.getByText('Board games')).toHaveCount(0);
  await expectAccessible(page, 'My stuff');

  // By what it is, where it is, and with a typing mistake.
  const search = page.getByLabel('Search my stuff');
  await search.fill('kayk');
  await expect(page.getByText(/^No exact match\. Close: 1 of/)).toBeVisible();
  await search.fill('B-21');
  await expect(thing(page, 'Stand mixer')).toBeVisible();
  await expect(thing(page, 'Sea kayak')).toHaveCount(0);
  await search.fill('piano');
  await expect(page.getByText('Nothing here matches “piano”.')).toBeVisible();
  await page.getByRole('button', { name: 'Show everything' }).click();
  await expect(search).toHaveValue('');

  // Filters stay when looking at a thing and going back.
  await page.getByRole('checkbox', { name: /^In an oversized spot/ }).check();
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(thing(page, 'Stand mixer')).toHaveCount(0);
  await expect(page).toHaveURL(/place=spot&view=list/);
  await expectAccessible(page, 'My stuff');
  await thing(page, 'Sea kayak').click();
  await expect(page.getByRole('heading', { name: 'Sea kayak', level: 1 })).toBeVisible(FIRST_VISIT);
  await expect(page.getByText('Oversized spot O-2', { exact: true })).toBeVisible();
  await expectAccessible(page, 'Sea kayak');
  await page.goBack();
  await expect(page.getByRole('checkbox', { name: /^In an oversized spot/ })).toBeChecked();
  await expect(thing(page, 'Stand mixer')).toHaveCount(0);
  // The menu starts again.
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'My stuff' })
    .click();
  await expect(thing(page, 'Stand mixer')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /^In an oversized spot/ })).not.toBeChecked();
});

test('things at home are there too, with photos, and those of a team', async ({ page }) => {
  test.setTimeout(120_000);
  const email = `robin-stuff-${Date.now()}@storage.test`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Robin Garage' },
  });
  expect(made.error).toBeNull();
  await svc
    .from('profiles')
    .update({ onboarded_at: new Date().toISOString(), own_places: true })
    .eq('email', email);
  const robin = await signedIn(email);
  const [homeId, ladderId] = [randomUUID(), randomUUID()];
  await addOwnPlace(robin, { id: homeId, kind: 'site', name: 'Home', parentId: null });
  await addOwnThings(robin, homeId, [
    { id: ladderId, title: 'Step ladder', size: 'large', brand: 'Werner', estimate: 6000 },
  ]);
  const png = PNG.sync.write(new PNG({ width: 80, height: 60 }));
  for (let i = 0; i < 2; i++)
    await addMyPhoto(robin, ladderId, randomUUID(), new Uint8Array(png).buffer);
  const batch = await makeOwnLabels(robin, 1);
  const [label] = await listLabels(robin, { batchId: batch });
  await labelOwn(robin, label!.code, { kind: 'item', id: ladderId });

  await signIn(page, email, '/stuff');
  await expect(page.getByText('1 thing in My places')).toBeVisible(FIRST_VISIT);
  await expect(page.getByText('$60', { exact: true })).toBeVisible();
  // The button on the photo opens both; the rest of the card, photo and all, opens the thing.
  const photo = page.getByRole('button', { name: 'Look at 2 photos of Step ladder' });
  const picture = thing(page, 'Step ladder').locator('img');
  await expect(picture).toHaveJSProperty('naturalWidth', 80);
  await photo.click();
  const viewer = page.getByRole('dialog', { name: 'Photos of Step ladder' });
  await expect(viewer.getByText('Photo 1 of 2')).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'Close' })).toBeFocused();
  const second = viewer.getByRole('img', {
    name: 'Step ladder, photo 2 of 2',
    includeHidden: true,
  });
  await expect(second).toHaveJSProperty('naturalWidth', 80);
  // As a swipe does.
  await viewer.getByRole('img', { name: 'Step ladder, photo 1 of 2' }).last().hover();
  await page.mouse.wheel(page.viewportSize()!.width, 0);
  await expect(viewer.getByText('Photo 2 of 2')).toBeVisible();
  await expectAccessible(page, 'My stuff');
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(photo).toBeFocused();
  await photo.click();
  await viewer.getByRole('link', { name: 'See details' }).click();
  await expect(page.getByRole('heading', { name: 'Step ladder', level: 1 })).toBeVisible(
    FIRST_VISIT,
  );
  await page.goBack();
  await picture.click();
  await expect(page.getByRole('button', { name: 'Look closer' })).toBeVisible(FIRST_VISIT);
  await expect(page.getByText('Werner')).toBeVisible();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible(FIRST_VISIT);
  await page.getByRole('link', { name: 'Step ladder' }).click();
  await expect(page.getByRole('heading', { name: 'Step ladder', level: 1 })).toBeVisible();
  // A phone's own camera on its label opens the same page.
  await page.goto(`/l/${label!.code}`);
  await expect(page).toHaveURL(`/stuff/${ladderId}`);

  // Tagged on its page, and found by that.
  await page.getByRole('button', { name: 'Donate' }).click();
  await expect(page.getByRole('button', { name: 'Donate' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect
    .poll(async () => (await robin.from('items').select('tags').eq('id', ladderId)).data?.[0]?.tags)
    .toEqual(['donate']);
  await expectAccessible(page, 'Step ladder');
  await page.goto('/stuff');
  await page.getByRole('checkbox', { name: /^Donate/ }).check();
  await expect(page).toHaveURL(/tag=donate/);
  await expect(thing(page, 'Step ladder')).toContainText('Donate');
  await page.goto(`/stuff/${ladderId}`);

  // Nora's things are not Robin's to see, until Robin is on Nora's team. Not Maya: team.spec.ts changes
  // her team, and can run at the same time.
  const norasEmail = `nora-${Date.now()}@storage.test`;
  const added = await client(status.SECRET_KEY).auth.admin.createUser({
    email: norasEmail,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: 'Nora Keeper' },
  });
  expect(added.error).toBeNull();
  const nora = await signedIn(norasEmail);
  const shed = randomUUID();
  await addOwnPlace(nora, { id: shed, kind: 'site', name: 'Shed', parentId: null });
  await addOwnThings(nora, shed, [{ id: randomUUID(), title: 'Sea kayak', size: 'large' }]);
  const kayak = await nora.from('items').select('id, owner_id').eq('title', 'Sea kayak').single();
  await page.goto(`/stuff/${kayak.data!.id}`);
  await expect(page.getByText('Sea kayak')).toHaveCount(0);
  await expect(page.getByText('This page could not be found.')).toBeVisible();
  await page.goto(`/stuff?of=${kayak.data!.owner_id}`);
  await expect(page.getByRole('heading', { name: 'My stuff', level: 1 })).toBeVisible();
  await expect(thing(page, 'Sea kayak')).toHaveCount(0);

  await inviteToTeam(nora, email, { role: 'view', spaceIds: null });
  try {
    await page.reload();
    await expect(page.getByText(/^Nora Keeper invited you to their team\./)).toBeVisible();
    const [invitation] = await listTeamsIAmOn(robin);
    await answerTeamInvitation(robin, invitation!.id, true);
    await page.goto('/stuff');
    // Hers are in the same list as their own, and can be picked out with the filters.
    await expect(page.getByRole('heading', { name: 'Our stuff' })).toBeVisible();
    await expect(thing(page, 'Step ladder')).toBeVisible();
    await expect(thing(page, 'Sea kayak')).toBeVisible();
    await page.getByRole('checkbox', { name: 'Nora Keeper' }).check();
    await expect(thing(page, 'Step ladder')).toHaveCount(0);
    await expectAccessible(page, 'My stuff');
    await page.getByLabel('Search these things').fill('kayak');
    await expect(page).toHaveURL(/q=kayak&whose=/);
    await thing(page, 'Sea kayak').click();
    await expect(page.getByRole('link', { name: 'All our stuff' })).toBeVisible(FIRST_VISIT);
  } finally {
    const member = (await listMyTeam(nora)).find((m) => m.email === email);
    if (member) await removeTeamMember(nora, member.id);
  }
});

test('the team has no things of their own there', async ({ page }) => {
  await signIn(page, 'admin@storage.test', '/stuff');
  await expect(page.getByRole('heading', { name: 'This is for customers' })).toBeVisible(
    FIRST_VISIT,
  );
});
