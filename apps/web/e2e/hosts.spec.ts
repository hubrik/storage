// A customer offers their crawlspace to store other people's things in, and an admin decides on it.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addOwnPlace, createStorageClient } from '@storage/api';
import { signIn } from './auth';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });

async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
}

test('a customer applies, is checked, refused, approved and paused', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const email = `hana-${Date.now()}@storage.test`;
  const name = `Hana ${Date.now()}`;
  const svc = client(status.SECRET_KEY);
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: name },
  });
  expect(made.error).toBeNull();
  const id = made.data.user!.id;
  await svc
    .from('profiles')
    .update({ onboarded_at: new Date().toISOString(), payouts_ready: true })
    .eq('id', id);
  const db = client(status.PUBLISHABLE_KEY);
  await db.auth.signInWithPassword({ email, password: 'password123' });
  const home = randomUUID();
  const crawl = randomUUID();
  await addOwnPlace(db, { id: home, kind: 'site', name: 'House', parentId: null });
  await addOwnPlace(db, { id: crawl, kind: 'locker', name: 'Crawlspace', parentId: home });
  await addOwnPlace(db, { id: randomUUID(), kind: 'shelf', name: 'Long locker', parentId: crawl });

  // Closed, so it is nowhere to be found.
  await signIn(page, email, '/places');
  await expect(page.getByRole('heading', { name: 'My places' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Become a host' })).toHaveCount(0);
  await page.goto('/places/host');
  await expect(page.getByText('It is not open yet.')).toBeVisible();

  // An admin invites them.
  const office = await (await browser.newContext()).newPage();
  await signIn(office, 'admin@storage.test', `/admin/customers/${id}`);
  await office.getByRole('button', { name: 'Let them apply to be a host' }).click();
  await expect(office.getByText('Invited: they can apply.')).toBeVisible();

  await page.goto(`/places/${crawl}`);
  await page.getByRole('link', { name: 'Offer this space' }).click();
  const space = page.getByRole('button', { name: 'Which space do you offer?' });
  await expect(space).toContainText('Crawlspace, House');
  // The whole home is only there to say where the rest is.
  await space.click();
  const places = page.getByRole('listbox', { name: 'Places' });
  await expect(places.getByRole('option', { name: 'House', exact: true })).toBeDisabled();
  await page.getByRole('combobox', { name: 'Find a place' }).fill('long');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/host-pick.png` });
  await places.getByRole('option', { name: /^Long locker/ }).click();
  await expect(space).toContainText('Long locker, Crawlspace, House');
  await space.click();
  await accessible(page);
  await places.getByRole('option', { name: /^Crawlspace, House/ }).click();
  await accessible(page);
  await page.getByLabel('Address').fill('12 Test Street, Nelson');
  await page.getByLabel(/^About the space/).fill('Dry, with a lock on the door.');
  await page.getByLabel(/^When people can come/).fill('Saturdays 9 to 12');
  await expect(page.getByLabel('A bin, each month ($)')).toHaveValue('15');
  await page.getByLabel('A bin, each month ($)').fill('0.50');
  await page.getByRole('button', { name: 'Send my application' }).click();
  await expect(page.getByText('A bin, each month: $1 to $500')).toBeVisible();
  await page.getByLabel('A bin, each month ($)').fill('18');
  await page.getByRole('button', { name: 'Send my application' }).click();
  await expect(
    page.getByRole('heading', { name: 'We are checking your application' }),
  ).toBeVisible();
  await accessible(page);

  // The admin sees what they wrote, and cannot approve before the checks.
  await office.goto('/admin/hosts');
  await office.getByRole('link', { name }).click();
  await expect(office.getByText('12 Test Street, Nelson', { exact: true })).toBeVisible();
  await expect(office.getByText(/\$18 a month for a bin/)).toBeVisible();
  await expect(office.getByRole('button', { name: 'Approve as a host' })).toHaveCount(0);
  await accessible(office);
  await office.getByLabel('Why (the host reads it)').fill('The door does not lock.');
  await office.getByRole('button', { name: 'Refuse' }).click();
  await expect(office.getByText('Why: The door does not lock.')).toBeVisible();

  await page.reload();
  await expect(page.getByText('The door does not lock.')).toBeVisible();
  await page.getByLabel('What should we look at again?').fill('There is a new lock.');
  await page.getByRole('button', { name: 'Ask us to look again' }).click();
  await expect(
    page.getByRole('heading', { name: 'We are checking your application' }),
  ).toBeVisible();

  // One result through the form, the others straight away.
  await office.reload();
  await office.getByRole('combobox', { name: /^Check/ }).selectOption('insurance');
  await office.getByLabel('Good until').fill('2030-05-01');
  await office.getByRole('button', { name: 'Save the result' }).click();
  await expect(office.getByText('Good until May 1, 2030.')).toBeVisible();
  const admin = client(status.PUBLISHABLE_KEY);
  await admin.auth.signInWithPassword({ email: 'admin@storage.test', password: 'password123' });
  const application = office.url().split('/').at(-1)!;
  for (const kind of [
    'identity',
    'criminal_record',
    'right_to_use',
    'zoning',
    'visit',
    'training',
  ] as const) {
    const { error } = await admin.rpc('record_host_check', {
      p_id: application,
      p_kind: kind,
      p_passed: true,
      p_checked_on: '2026-12-01',
      p_expires_on: '2030-05-01',
    });
    expect(error).toBeNull();
  }
  await office.reload();
  await office.getByRole('button', { name: 'Approve as a host' }).click();
  await expect(office.getByRole('button', { name: 'Pause them' })).toBeVisible();
  await accessible(office);

  // Approved: the prices are still theirs, and they can take a break.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'You are approved' })).toBeVisible();
  await expect(page.getByLabel('Address', { exact: true })).toHaveCount(0);
  await page.getByLabel('A bin, each month ($)').fill('20');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved.')).toBeVisible();

  // The week they are open, and someone who helps.
  await page.getByLabel('Saturday, from').fill('09:00');
  await page.getByRole('button', { name: 'Save the times' }).click();
  await expect(page.getByText('Saturday: give both times, or leave both empty.')).toBeVisible();
  await page.getByLabel('Saturday, until').fill('12:00');
  await page.getByRole('button', { name: 'Save the times' }).click();
  await expect(
    page.getByRole('region', { name: 'Opening times' }).getByText('Saved.'),
  ).toBeVisible();
  const helper = `help-${Date.now()}@storage.test`;
  await svc.auth.admin.createUser({ email: helper, email_confirm: true });
  await page.getByLabel('Their name').fill('Hal');
  await page.getByLabel('Their email').fill(helper);
  await page.getByRole('button', { name: 'Add a helper' }).click();
  await expect(page.getByText(/We still have to check them/)).toBeVisible();
  await accessible(page);

  // The admin checks the helper, and adds a practice once the host has read the training.
  await office.reload();
  await expect(office.getByText('Saturday 9 am to 12 pm')).toBeVisible();
  const helpers = office.getByRole('region', { name: 'Helpers' });
  await helpers.getByLabel('Good until').fill('2030-05-01');
  await helpers.getByRole('button', { name: 'Hal passed ID and criminal record' }).click();
  await expect(helpers.getByText(/Checked, good until May 1, 2030/)).toBeVisible();
  const storing = office.getByRole('region', { name: 'Who stores there' });
  await storing.getByLabel('Customer’s email').fill('jordan@storage.test');
  await storing.getByRole('button', { name: 'Add a practice' }).click();
  await expect(storing.getByText('Practice, 0 things in 0 bins')).toBeVisible();
  await accessible(office);
  await storing.getByRole('button', { name: 'End the practice' }).click();
  await storing.getByRole('button', { name: 'Yes, end it' }).click();
  await expect(storing.getByText(/^Practice, ended/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Checked, good until May 1, 2030/)).toBeVisible();
  await page.getByRole('button', { name: 'Remove Hal' }).click();
  await expect(page.getByText(helper)).toHaveCount(0);

  await page.getByRole('button', { name: 'Take a break' }).click();
  await expect(page.getByRole('heading', { name: 'You are taking a break' })).toBeVisible();

  await office.getByLabel('Why (the host reads it)').first().fill('A complaint.');
  await office.getByRole('button', { name: 'Pause them' }).click();
  await expect(office.getByRole('button', { name: 'End the pause' })).toBeVisible();
  await expect(office.getByText(/\$20 a month for a bin/)).toBeVisible();
  await page.reload();
  await expect(page.getByText('A complaint.')).toBeVisible();
  await page.getByRole('button', { name: 'Stop being a host' }).click();
  await page.getByRole('button', { name: 'Yes, stop' }).click();
  await expect(page.getByRole('heading', { name: 'Become a host' })).toBeVisible();
});
