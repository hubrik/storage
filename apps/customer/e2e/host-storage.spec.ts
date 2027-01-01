// Someone finds a host, asks, brings things, checks them on their own phone, and collects them. The
// host answers in the app; at the door the host's half goes through the database, as the staff app's
// own test does it on a screen.
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { admin, giveCard, newCode, newCustomer, newHost } from '../../staff/e2e/people';
import { axe, openFromMenu, signInWithCode, smallTargets } from './helpers';

test.use({ storageState: { cookies: [], origins: [] } });

const must = <T extends { error: unknown }>(answer: T): T => {
  expect(answer.error).toBeNull();
  return answer;
};
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/app-${name}.png` });
};

test('stores with a host, from asking to collecting', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const svc = admin();
  const host = await newHost('Holly');
  const renter = await newCustomer('Riley');
  must(
    await svc
      .from('profiles')
      .update({ host_renter_invited: true, onboarded_at: new Date().toISOString() })
      .in('id', [renter.id, host.id]),
  );
  const button = (p: Page, name: string | RegExp) =>
    p.getByRole('button', { name }).filter({ visible: true });

  await signInWithCode(page, renter.email);
  await openFromMenu(page, 'Transfer');
  await button(page, /^Store with a host/).click();
  await button(page, 'Find a host').click();
  await page.getByLabel('How many bins?').fill('2');
  await page.getByRole('textbox', { name: 'Part of town or name' }).fill('nowhere');
  await expect(page.getByText('Nobody here matches that.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Part of town or name' }).fill('uphill holly');
  const theirs = button(page, /^Holly, Uphill, Nelson/).first();
  await expect(theirs).toContainText('$30 a month, and $10 once to take it in.');
  await expect(page.getByText(/9 Test Street/)).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, 'find');
  await theirs.click();
  // Nobody is asked without a card.
  await expect(button(page, 'Add a card')).toBeVisible();
  await expect(button(page, 'Ask Holly')).toBeDisabled();
  await shot(page, 'card');
  await giveCard(renter.id);
  await button(page, 'Back').click();
  await button(page, 'Back').click();
  await button(page, 'Find a host').click();
  await page.getByLabel('How many bins?').fill('2');
  await theirs.click();
  await button(page, 'Ask Holly').click();
  await expect(page.getByText('Say what you want to bring.')).toBeVisible();
  await page.getByLabel('In a few words').fill('Winter clothes in two bins');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    button(page, 'Choose a photo').click(),
  ]);
  await chooser.setFiles('assets/images/icon.png');
  await expect(page.getByRole('img', { name: 'Photo 1 of what you bring' })).toBeVisible();
  const days = page.getByRole('radiogroup', { name: 'Day' }).getByRole('radio');
  await days.nth(1).click();
  await page.getByRole('radiogroup', { name: 'Time' }).getByRole('radio').first().click();
  await button(page, 'Ask Holly').click();
  await expect(page.getByText('Say yes to the rules first.')).toBeVisible();
  await page.getByRole('checkbox', { name: 'I agree to these rules' }).click();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, 'ask');
  await button(page, 'Ask Holly').click();
  await expect(page.getByText('Waiting for Holly').filter({ visible: true })).toBeVisible();
  await expect(page.getByText(/9 Test Street/)).toHaveCount(0);

  // The host reads it, with the photo, and says yes.
  const other = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const theirPage = await other.newPage();
  await signInWithCode(theirPage, host.email);
  await theirPage.getByRole('tab', { name: 'Places' }).click();
  await button(theirPage, /^Hosting/).click();
  await expect(theirPage.getByText('Winter clothes in two bins')).toBeVisible();
  await expect(theirPage.getByRole('img', { name: /^Photo 1 of what Riley/ })).toBeVisible();
  expect(await axe(theirPage)).toEqual([]);
  await shot(theirPage, 'request');
  await button(theirPage, 'Yes, Riley can come').click();
  await expect(theirPage.getByText(/^Riley can come\./)).toBeVisible();
  await theirPage.getByLabel('Part of town').fill('12 Uphill');
  await button(theirPage, 'Save what people read').click();
  await expect(theirPage.getByText(/^Leave numbers out/)).toBeVisible();
  await other.close();

  // They come now. The code is on the screen.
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
  await expect(page.getByText('Holly said yes')).toBeVisible();
  await expect(page.getByText('Address: 9 Test Street, Nelson')).toBeVisible();
  await expect(page.getByText(`${code!.slice(0, 3)} ${code!.slice(3)}`)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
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
  must(await seal('B200'));
  must(await host.db.rpc('finish_host_visit', { p_visit_id: visitId, p_on: true }));

  // It shows by itself. First something is wrong, then it is right.
  await expect(page.getByText('Check it before you leave')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/closed with seal B200/)).toBeVisible();
  await expect(button(page, /^Boots/)).toBeVisible();
  await expect(page.getByText('With your yes we charge $20 to your card.')).toBeVisible();
  await expect(page.getByText('1 bin at $15 a month')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await shot(page, 'check');
  await button(page, 'Something is not right').click();
  await page.getByLabel(/^What is not right/).fill('The number is another one');
  await button(page, 'Send it back').click();
  await expect(page.getByText(/You said: The number is another one/)).toBeVisible();
  must(await seal('B201'));
  must(await host.db.rpc('finish_host_visit', { p_visit_id: visitId, p_on: true }));
  await expect(page.getByText(/closed with seal B201/)).toBeVisible({ timeout: 15_000 });
  await button(page, 'Yes, all of it is right').click();
  await expect(page.getByText('Your things are with Holly.')).toBeVisible();
  await expect(page.getByText('Bin 1, seal B201').first()).toBeVisible();
  await expect(page.getByText(/^Next payment: \$15 on /)).toBeVisible();
  await expect(page.getByText(/^Holly, .* to .*, 20/)).toBeVisible();
  await shot(page, 'stored');

  // A card that does not work, and what the host sees of it.
  must(await svc.from('host_charges').update({ status: 'failed' }).eq('renter_id', renter.id));
  await page.reload();
  await expect(page.getByText('A payment did not go through')).toBeVisible();
  await expect(button(page, 'Change card')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await shot(page, 'unpaid');
  must(
    await svc
      .from('host_charges')
      .update({
        status: 'paid',
        paid_at: new Date().toISOString(),
        payment_intent_id: `pi_${renter.id}`,
      })
      .eq('renter_id', renter.id),
  );
  await page.reload();
  await expect(page.getByText('Paid', { exact: true })).toBeVisible();

  // Notice, and taking it back.
  await button(page, 'End the storage').click();
  await button(page, 'Yes, give notice').click();
  await expect(page.getByText(/^The storage ends on .* You gave notice\./)).toBeVisible();
  await button(page, 'Take the notice back').click();
  await expect(page.getByText('The storage goes on.')).toBeVisible();

  // Collect one of them, then call it off.
  await button(page, 'Collect things').click();
  await page.getByRole('checkbox', { name: /^Boots/ }).click();
  await days.nth(2).click();
  await page.getByRole('radiogroup', { name: 'Time' }).getByRole('radio').first().click();
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, 'collect');
  await button(page, 'Collect 1 thing').click();
  await expect(page.getByText('You collect things')).toBeVisible();
  await button(page, 'Call it off').click();
  await button(page, 'Yes, call it off').click();
  await expect(page.getByText('You called it off')).toBeVisible();
  await expect(button(page, 'Collect things')).toBeVisible();

  // The host sees what it brought, after our share.
  const earns = await (
    await browser.newContext({ storageState: { cookies: [], origins: [] } })
  ).newPage();
  await signInWithCode(earns, host.email);
  await earns.getByRole('tab', { name: 'Places' }).click();
  await button(earns, /^Hosting/).click();
  await expect(earns.getByText(/^STOR.IST keeps 20% of the rent\./)).toBeVisible();
  await expect(earns.getByText('$17', { exact: true })).toBeVisible();
  await expect(earns.getByText('Paid to you')).toBeVisible();
  expect(await axe(earns)).toEqual([]);
  await shot(earns, 'earned');
});
