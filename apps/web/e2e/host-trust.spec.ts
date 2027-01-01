// A practice claim and a practice move-out, from the first word to the last, as the person who stores,
// the host and the office see them.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { admin, newCustomer, newHost, newStay } from '../../staff/e2e/people';
import { signIn } from './auth';

const must = <T extends { error: unknown }>(answer: T): T => {
  expect(answer.error).toBeNull();
  return answer;
};
async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
}
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/trust-${name}.png`, fullPage: true });
};

test('a practice claim, surprise check and move-out are finished', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const svc = admin();
  const host = await newHost('Hilda');
  const renter = await newCustomer('Rowan');
  must(
    await svc
      .from('profiles')
      .update({ host_renter_invited: true, onboarded_at: new Date().toISOString() })
      .in('id', [renter.id, host.id]),
  );
  const stay = await newStay(host, renter);

  // Something is damaged.
  await signIn(page, renter.email, '/transfer/host');
  await page.getByRole('link', { name: 'Problems and reviews' }).click();
  await page.getByRole('button', { name: 'Something is wrong' }).click();
  await page.getByText('Something is damaged', { exact: true }).click();
  await page.getByLabel(/^What happened/).fill('The sleeve of the coat is wet and torn.');
  await page.getByRole('button', { name: 'Send it' }).click();
  await expect(page.getByText(/Which things|Choose|Pick/).first()).toBeVisible();
  await page.getByLabel('Coat').check();
  await page.getByLabel(/^Photos/).setInputFiles('src/app/apple-icon.png');
  await expect(page.getByRole('img', { name: 'Photo 1 of what is wrong' })).toBeVisible();
  await page.getByLabel(/^What do you ask for/).fill('80');
  await accessible(page);
  await shot(page, 'claim-form');
  await page.getByRole('button', { name: 'Send it' }).click();
  await expect(page.getByText('The sleeve of the coat is wet and torn.')).toBeVisible();
  await expect(page.getByText(/\$80/)).toBeVisible();
  await accessible(page);
  await shot(page, 'claim');

  // The host reads it, without the amount, and answers.
  const theirPage = await (await browser.newContext()).newPage();
  await signIn(theirPage, host.email, '/transfer/host/problems');
  await expect(theirPage.getByText('The sleeve of the coat is wet and torn.')).toBeVisible();
  await expect(theirPage.getByText(/\$80/)).toHaveCount(0);
  await theirPage.getByLabel(/^Add what you know/).fill('A pipe leaked on Monday.');
  await theirPage.getByRole('button', { name: 'Add it' }).click();
  await expect(theirPage.getByText('A pipe leaked on Monday.').first()).toBeVisible();
  await accessible(theirPage);
  await shot(theirPage, 'claim-host');

  // The office asks, and closes it.
  const office = await (await browser.newContext()).newPage();
  await signIn(office, 'admin@storage.test', `/admin/hosts/${host.applicationId}`);
  const claims = office.getByRole('region', { name: 'What went wrong' });
  await expect(claims.getByText(/Asks for \$80/)).toBeVisible();
  await expect(claims.getByRole('img', { name: /^Photo 1/ })).toBeVisible();
  await claims.getByLabel(/^A question or an answer/).fill('Is the floor dry now?');
  await claims.getByRole('button', { name: 'Write to both' }).click();
  await expect(claims.getByText('Is the floor dry now?')).toBeVisible();
  await accessible(office);
  await shot(office, 'claim-office');
  await claims.getByRole('radio', { name: 'The person who stores is right' }).check();
  await claims.getByLabel(/^Why/).fill('The leak was in the space.');
  await claims.getByRole('button', { name: 'Close it' }).click();
  await expect(claims.getByText(/The leak was in the space\./)).toBeVisible();
  await page.reload();
  await expect(page.getByText('Closed: we agree with you')).toBeVisible();
  await expect(page.getByText('The leak was in the space.')).toBeVisible();
  await expect(page.getByText('Is the floor dry now?')).toBeVisible();

  // A surprise check. The host does it in the staff app, which has its own test.
  await office.getByRole('button', { name: 'Ask for a practice check' }).click();
  const checks = office.getByRole('region', { name: 'Surprise checks' });
  await expect(checks.getByText('no photo')).toBeVisible();
  await theirPage.goto('/places/host');
  await expect(theirPage.getByText(/surprise check/i).first()).toBeVisible();
  await accessible(theirPage);
  await shot(theirPage, 'check-host');
  const { data: check } = must(
    await svc
      .from('host_spot_checks')
      .select('id')
      .eq('application_id', host.applicationId)
      .single(),
  );
  const path = `${host.id}/${crypto.randomUUID()}.jpg`;
  must(
    await host.db.storage
      .from('host-photos')
      .upload(path, new Uint8Array([255, 216, 255]), { contentType: 'image/jpeg' }),
  );
  must(
    await host.db.rpc('answer_host_check', {
      p_check_id: check!.id,
      p_bin_id: stay.bin,
      p_seal: 'P100',
      p_photo: path,
    }),
  );
  await office.reload();
  await expect(checks.getByText(/the host read seal P100/)).toBeVisible();
  await checks.getByRole('button', { name: 'It is right', exact: true }).click();
  await expect(checks.getByRole('button', { name: 'It is right', exact: true })).toHaveCount(0);

  // Everything has to leave.
  await office.getByRole('button', { name: 'Practice a move-out' }).click();
  await office.getByLabel(/^Why\. Everyone/).fill('Water in the crawlspace');
  await shot(office, 'move-out-start');
  await office.getByRole('button', { name: 'Start the practice' }).click();
  const out = office.getByRole('region', { name: 'Moving everything out' });
  await expect(out.getByText('Has not booked a time to collect yet.')).toBeVisible();
  await out.getByRole('button', { name: 'We have Bin 1' }).click();
  await out.getByRole('radio', { name: 'Yes' }).check();
  await out.getByRole('button', { name: 'Save' }).click();
  await expect(out.getByText(/✓ Bin 1/)).toBeVisible();
  await accessible(office);
  await shot(office, 'move-out-office');
  await out.getByRole('button', { name: 'We have Kayak' }).click();
  await out.getByRole('button', { name: 'Save' }).click();
  await out.getByRole('button', { name: 'Everything is out' }).click();
  await expect(out.getByText(/everything out/)).toBeVisible();

  // A practice moved nothing.
  const { data: things } = must(
    await renter.db.from('items').select('title, status').order('title'),
  );
  expect(things).toEqual([
    { title: 'Boots', status: 'stored' },
    { title: 'Coat', status: 'stored' },
    { title: 'Kayak', status: 'stored' },
  ]);
});

test('a host has to stop, and we collect what is left', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const svc = admin();
  const host = await newHost('Hedy');
  const renter = await newCustomer('Ravi');
  must(
    await svc
      .from('profiles')
      .update({ host_renter_invited: true, onboarded_at: new Date().toISOString() })
      .in('id', [renter.id, host.id]),
  );
  await newStay(host, renter, false);

  const theirPage = await (await browser.newContext()).newPage();
  await signIn(theirPage, host.email, '/places/host');
  await theirPage.getByRole('button', { name: 'I have to stop at once' }).click();
  await theirPage.getByLabel(/^What happened/).fill('The river is in the crawlspace.');
  await accessible(theirPage);
  await theirPage.getByRole('button', { name: 'Tell STOR.IST' }).click();
  await expect(theirPage.getByText(/We know/).first()).toBeVisible();

  const office = await (await browser.newContext()).newPage();
  await signIn(office, 'admin@storage.test', '/admin/hosts');
  const stops = office.getByRole('region', { name: 'Has to stop at once' });
  await expect(stops.getByText(/The river is in the crawlspace/).first()).toBeVisible();
  await stops.getByRole('link', { name: /^Hedy/ }).first().click();
  await office.getByRole('button', { name: 'Move everything out' }).click();
  await office.getByLabel(/^Why\. Everyone/).fill('Water in the crawlspace');
  await office.getByRole('button', { name: 'Start, and tell everyone' }).click();
  const out = office.getByRole('region', { name: 'Moving everything out' });
  await expect(out.getByText('Has not booked a time to collect yet.')).toBeVisible();

  await signIn(page, renter.email, '/transfer/host');
  await expect(page.getByText(/Water in the crawlspace/)).toBeVisible();
  await accessible(page);
  await shot(page, 'move-out-renter');
  await page.getByRole('button', { name: /please collect it/ }).click();
  await expect(page.getByText(/You asked us to collect it/)).toBeVisible();
  await office.reload();
  await expect(out.getByText('Cannot come. We collect it.')).toBeVisible();
  await out.getByRole('button', { name: 'We have Kayak' }).click();
  const where = out.getByRole('button', { name: 'Where does it go?' });
  await where.click();
  await office.getByRole('listbox', { name: 'Places' }).getByRole('option').last().click();
  await expect(where).not.toContainText('Choose a room or locker');
  await out.getByRole('button', { name: 'Save' }).click();
  await expect(out.getByText(/✓ Kayak, to /)).toBeVisible();
  await accessible(office);
  await shot(office, 'move-out-real');
  await page.reload();
  const { data: kayak } = must(
    await svc
      .from('items')
      .select('status, locations(hosted)')
      .eq('title', 'Kayak')
      .eq('owner_id', renter.id)
      .single(),
  );
  expect(kayak).toEqual({ status: 'stored', locations: { hosted: false } });
  await accessible(page);
});
