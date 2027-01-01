// Someone stores with a host on the website: finds one, asks, checks the handover and collects. At the
// door the host's half goes through the database, as the staff app's own test does it on a screen.
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { admin, giveCard, newCode, newCustomer, newHost } from '../../staff/e2e/people';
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
    await page.screenshot({ path: `${process.env.SHOTS}/web-${name}.png`, fullPage: true });
};

test('stores with a host, from asking to collecting', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const svc = admin();
  const host = await newHost('Hope');
  const renter = await newCustomer('Remy');
  must(
    await svc
      .from('profiles')
      .update({ onboarded_at: new Date().toISOString() })
      .in('id', [renter.id, host.id]),
  );

  // Not open, until an admin invites them.
  await signIn(page, renter.email, '/transfer');
  await expect(page.getByRole('link', { name: /^Retrieve/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Store with a host/ })).toHaveCount(0);
  await page.goto('/transfer/host/find');
  await expect(page.getByText('It is not open yet.')).toBeVisible();
  const office = await (await browser.newContext()).newPage();
  await signIn(office, 'admin@storage.test', `/admin/customers/${renter.id}`);
  await office.getByRole('button', { name: 'Let them store with a host' }).click();
  await expect(office.getByText('Invited: they can find a host and store there.')).toBeVisible();

  await page.goto('/transfer');
  await page.getByRole('link', { name: /^Store with a host/ }).click();
  await page.getByRole('link', { name: 'Find a host' }).click();
  await page.getByLabel('How many bins?').fill('2');
  await page.getByRole('button', { name: 'Show who has room' }).click();
  await expect(page).toHaveURL(/bins=2/);
  await page.getByLabel('Part of town or name').fill('nowhere');
  await expect(page.getByText('Nobody here matches that.')).toBeVisible();
  await page.getByLabel('Part of town or name').fill('hope');
  const theirs = page.getByRole('link', { name: /^Hope, Uphill, Nelson/ }).first();
  await expect(theirs).toContainText('$30 a month, and $10 once to take it in.');
  await accessible(page);
  await shot(page, 'find');
  await page.goto(`/transfer/host/find?bins=2&large=0&host=${host.applicationId}`);

  // Nobody is asked without a card.
  await expect(page.getByRole('button', { name: 'Add a card' })).toBeVisible();
  await expect(page.getByLabel('In a few words')).toHaveCount(0);
  await accessible(page);
  await giveCard(renter.id);
  await page.reload();

  await page.getByLabel('In a few words').fill('Winter clothes in two bins');
  await page.getByLabel(/^Photos/).setInputFiles('src/app/apple-icon.png');
  await expect(page.getByRole('img', { name: 'Photo 1 of what you bring' })).toBeVisible();
  const day = page.getByRole('group', { name: 'Day' }).locator('label');
  const time = page.getByRole('group', { name: 'Time' }).locator('label');
  await page.getByRole('button', { name: 'Ask Hope' }).click();
  await expect(page.getByText('Pick a time.')).toBeVisible();
  await day.nth(1).click();
  await time.first().click();
  await page.getByRole('button', { name: 'Ask Hope' }).click();
  await expect(page.getByText('Say yes to the rules first.')).toBeVisible();
  await page.getByLabel('I agree to these rules').check();
  await accessible(page);
  await shot(page, 'ask');
  await page.getByRole('button', { name: 'Ask Hope' }).click();
  await expect(page.getByText('Waiting for Hope')).toBeVisible();
  await expect(page.getByText(/9 Test Street/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Another time' }).click();
  await day.nth(2).click();
  await time.first().click();
  await page.getByRole('button', { name: 'Change the time' }).click();
  await expect(page.getByText('Time changed.')).toBeVisible();

  // The host changes what people read, and says yes.
  const theirPage = await (await browser.newContext()).newPage();
  await signIn(theirPage, host.email, '/places/host');
  await expect(theirPage.getByText('Winter clothes in two bins')).toBeVisible();
  await expect(theirPage.getByRole('img', { name: /^Photo 1 of what Remy/ })).toBeVisible();
  await theirPage.getByLabel('Part of town').fill('12 Uphill');
  await theirPage.getByRole('button', { name: 'Save what people read' }).click();
  await expect(theirPage.getByText(/^Leave numbers out/)).toBeVisible();
  await theirPage.getByLabel('Part of town').fill('Uphill, Nelson');
  await theirPage.getByRole('button', { name: 'Save what people read' }).click();
  await expect(
    theirPage.getByRole('region', { name: 'What people read' }).getByText('Saved.'),
  ).toBeVisible();
  await accessible(theirPage);
  await shot(theirPage, 'request');
  await theirPage.getByRole('button', { name: 'Yes, Remy can come' }).click();
  await expect(theirPage.getByText(/^Brings things/)).toBeVisible();

  // They come now. The code is on the page.
  const { data: visit } = must(
    await svc
      .from('host_visits')
      .update({ starts_at: new Date().toISOString() })
      .eq('application_id', host.applicationId)
      .select('id, stay_id, code')
      .single(),
  );
  const { id: visitId, stay_id: stayId, code } = visit as Record<string, string>;
  await page.reload();
  await expect(page.getByText('Hope said yes')).toBeVisible();
  await expect(page.getByText('Address: 9 Test Street, Nelson')).toBeVisible();
  await expect(page.getByText(`${code!.slice(0, 3)} ${code!.slice(3)}`)).toBeVisible();
  await accessible(page);
  await shot(page, 'code');

  const [bin, coat, boots, label] = [randomUUID(), randomUUID(), randomUUID(), newCode()];
  must(await svc.from('labels').insert({ code: label }));
  must(await host.db.rpc('open_host_visit', { p_visit_id: visitId, p_code: code }));
  must(
    await host.db.rpc('host_add_bin', { p_stay_id: stayId, p_bin_id: bin, p_label_code: label }),
  );
  for (const [id, title] of [
    [coat, 'Coat'],
    [boots, 'Boots'],
  ]) {
    must(
      await host.db.rpc('host_take_in', {
        p_stay_id: stayId,
        p_item_id: id,
        p_title: title,
        p_bin_id: bin,
      }),
    );
    must(
      await svc
        .from('item_photos')
        .insert({ item_id: id, storage_path: `${id}/a.jpg`, kind: 'intake' }),
    );
  }
  const seal = (number: string) =>
    host.db.rpc('seal_host_bin', { p_visit_id: visitId, p_bin_id: bin, p_seal: number });
  const finish = (id: string) => host.db.rpc('finish_host_visit', { p_visit_id: id, p_on: true });
  const once = Date.now().toString(36).toUpperCase();
  must(await seal(`C${once}`));
  must(await finish(visitId!));

  // It shows by itself. First something is wrong, then it is right.
  await expect(page.getByText('Check it before you leave')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(`closed with seal C${once}`)).toBeVisible();
  await expect(page.getByText('With your yes we charge $20 to your card.')).toBeVisible();
  await accessible(page);
  await shot(page, 'check');
  await page.getByRole('button', { name: 'Something is not right' }).click();
  await page.getByLabel(/^What is not right/).fill('The number is another one');
  await page.getByRole('button', { name: 'Send it back' }).click();
  await expect(page.getByText(/You said: The number is another one/)).toBeVisible();
  must(await seal(`D${once}`));
  must(await finish(visitId!));
  await expect(page.getByText(`closed with seal D${once}`)).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Yes, all of it is right' }).click();
  await expect(page.getByText(`Bin 1, seal D${once}`).first()).toBeVisible();
  await expect(page.getByText(/^Next payment: \$15 on /)).toBeVisible();

  // A card that does not work: the renter changes it, and the office sees it. Then it is paid.
  const charge = (set: {
    status: string;
    paid_at?: string;
    payment_intent_id?: string;
    last_error?: string;
  }) => svc.from('host_charges').update(set).eq('renter_id', renter.id);
  must(await charge({ status: 'failed', last_error: 'card_declined' }));
  await page.reload();
  await expect(page.getByText('A payment did not go through')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Change card' })).toBeVisible();
  await accessible(page);
  await shot(page, 'unpaid');
  await office.goto('/admin/hosts');
  await expect(
    office.getByRole('region', { name: 'Payments to look at' }).getByText(/^Remy/).first(),
  ).toBeVisible();
  await accessible(office);
  must(
    await charge({
      status: 'paid',
      paid_at: new Date().toISOString(),
      payment_intent_id: `pi_${renter.id}`,
    }),
  );
  await page.goto('/money');
  await expect(
    page.getByRole('region', { name: 'Storage with a host' }).getByText('Paid', { exact: true }),
  ).toBeVisible();
  await accessible(page);
  await theirPage.goto('/places/host');
  const earned = theirPage.getByRole('region', { name: 'What you earn' });
  await expect(earned.getByText('$17', { exact: true })).toBeVisible();
  await expect(earned.getByText('Paid to you')).toBeVisible();
  await accessible(theirPage);
  await shot(theirPage, 'earned');
  await page.goto('/transfer/host');

  // Notice, and taking it back.
  await page.getByRole('button', { name: 'End the storage' }).click();
  await page.getByRole('button', { name: 'Yes, give notice' }).click();
  await expect(page.getByText(/^The storage ends on .* You gave notice\./)).toBeVisible();
  await page.getByRole('button', { name: 'Take the notice back' }).click();
  await expect(page.getByRole('button', { name: 'End the storage' })).toBeVisible();

  // They collect one, and the seal is broken: the office sees that.
  await page.getByRole('button', { name: 'Collect things' }).click();
  await page.getByLabel(/^Boots/).check();
  await day.nth(2).click();
  await time.first().click();
  await accessible(page);
  await shot(page, 'collect');
  await page.getByRole('button', { name: 'Book it' }).click();
  await expect(page.getByText('You collect things')).toBeVisible();
  const { data: out } = must(
    await svc
      .from('host_visits')
      .update({ starts_at: new Date().toISOString() })
      .eq('stay_id', stayId)
      .eq('kind', 'out')
      .select('id, code')
      .single(),
  );
  const { id: outId, code: outCode } = out as Record<string, string>;
  must(await host.db.rpc('open_host_visit', { p_visit_id: outId, p_code: outCode }));
  must(await host.db.rpc('check_host_seal', { p_visit_id: outId, p_bin_id: bin, p_whole: false }));
  await office.goto(`/admin/hosts/${host.applicationId}`);
  await expect(office.getByText('1 seal was broken or different.')).toBeVisible();
  await office.getByRole('button', { name: 'Pay back' }).click();
  await expect(office.getByLabel('How much ($)')).toHaveValue('20.00');
  await expect(office.getByText('Uphill, Nelson')).toBeVisible();
  await accessible(office);
  await shot(office, 'office');
});
