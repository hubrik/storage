// In the app: someone tells us that something is damaged, the host answers, and everything has to leave.
import { expect, test, type Page } from '@playwright/test';
import { admin, newCustomer, newHost, newStay } from '../../staff/e2e/people';
import { axe, openFromMenu, signInWithCode, smallTargets } from './helpers';

test.use({ storageState: { cookies: [], origins: [] } });

const must = <T extends { error: unknown }>(answer: T): T => {
  expect(answer.error).toBeNull();
  return answer;
};
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/app-trust-${name}.png`, fullPage: true });
};
const fine = async (page: Page) => {
  expect(await axe(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
};

test('a problem, a review, blocking and a move-out', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const svc = admin();
  const host = await newHost('Hattie');
  const renter = await newCustomer('Robin');
  must(
    await svc
      .from('profiles')
      .update({ host_renter_invited: true, onboarded_at: new Date().toISOString() })
      .in('id', [renter.id, host.id]),
  );
  const stay = await newStay(host, renter, false);
  const button = (p: Page, name: string | RegExp) =>
    p.getByRole('button', { name }).filter({ visible: true });

  await signInWithCode(page, renter.email);
  await openFromMenu(page, 'Transfer');
  await button(page, /^Store with a host/).click();
  await button(page, 'Problems and reviews').click();
  await button(page, 'Something is wrong').click();
  await page.getByRole('checkbox', { name: 'Something is damaged' }).click();
  await page.getByRole('checkbox', { name: 'Coat' }).click();
  await page.getByLabel(/^What happened/).fill('The coat is wet and torn.');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    button(page, 'Choose a photo').click(),
  ]);
  await chooser.setFiles('assets/images/icon.png');
  await expect(page.getByRole('img', { name: 'Photo 1 of what is wrong' })).toBeVisible();
  await fine(page);
  await shot(page, 'claim-form');
  await button(page, 'Send it').click();
  await expect(page.getByText('The coat is wet and torn.')).toBeVisible();
  await expect(page.getByText('We are looking at it')).toBeVisible();
  await fine(page);
  await shot(page, 'claim');

  // A review, and blocking and back.
  await button(page, 'Review Hattie').click();
  await page.getByRole('checkbox', { name: '4 stars' }).click();
  await page.getByLabel(/^A few words/).fill('Kind and on time.');
  await fine(page);
  await button(page, 'Save the review').click();
  await expect(page.getByText('You gave 4 stars: Kind and on time.')).toBeVisible();
  await button(page, 'Block Hattie').click();
  await button(page, 'Yes, block them').click();
  await button(page, 'Stop blocking Hattie').click();
  await expect(button(page, 'Block Hattie')).toBeVisible();

  // The host answers, and sees where to stop at once.
  const other = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const theirPage = await other.newPage();
  await signInWithCode(theirPage, host.email);
  await theirPage.getByRole('tab', { name: 'Places' }).click();
  await button(theirPage, /^Hosting/).click();
  await button(theirPage, 'Problems and reviews').click();
  await button(theirPage, 'Add what you know').click();
  await theirPage.getByLabel(/^What do you know/).fill('A pipe leaked on Monday.');
  await button(theirPage, 'Add it').click();
  await expect(theirPage.getByText('A pipe leaked on Monday.')).toBeVisible();
  await fine(theirPage);
  await other.close();

  // Everything has to leave, and they cannot come.
  must(
    await stay.office.rpc('start_host_move_out', {
      p_application_id: host.applicationId,
      p_practice: false,
      p_reason: 'Water in the crawlspace',
      p_collect_by: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
    }),
  );
  await page.goto('/host-storage');
  await expect(page.getByText(/Water in the crawlspace/)).toBeVisible();
  await fine(page);
  await shot(page, 'leaving');
  await button(page, 'I cannot come, please collect it').click();
  await expect(page.getByText(/^You asked us to collect it/)).toBeVisible();
});
