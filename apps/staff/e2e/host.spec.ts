// A host reads the training, then takes in, moves and takes back a test renter's things.
import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { admin, newCode, newCustomer, signIn, status } from './people';

async function typeCode(page: Page, code: string) {
  await page.getByRole('button', { name: 'Type the code instead' }).click();
  await page.getByLabel('Label code').fill(code);
  await page.getByRole('button', { name: 'Use this code' }).click();
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};

const must = <T extends { error: unknown }>(answer: T): T => {
  expect(answer.error).toBeNull();
  return answer;
};

test('a host takes in a test renter’s things', async ({ page }) => {
  const svc = admin();
  const host = await newCustomer('Hanna');
  const renter = await newCustomer('Remy');
  await svc.from('profiles').update({ host_invited: true }).eq('id', host.id);
  const home = randomUUID();
  const room = randomUUID();
  for (const [id, kind, name, parent] of [
    [home, 'site', 'House', null],
    [room, 'locker', 'Crawlspace', home],
  ] as const)
    must(
      await host.db.rpc('add_own_place', {
        p_id: id,
        p_kind: kind,
        p_name: name,
        p_parent_id: parent,
      }),
    );
  must(
    await host.db.rpc('save_host_application', {
      p_location_id: room,
      p_address: '9 Test Street, Nelson',
      p_about: 'Dry, with a lock on the door.',
      p_times: 'Saturdays',
      p_right_to_use: 'own',
      p_key_holders: '',
      p_bins_max: 2,
      p_large_max: 1,
      p_bin_price: 1500,
      p_large_price: 2000,
      p_bin_intake: 500,
      p_thing_intake: 300,
    }),
  );
  const { data: application } = must(
    await svc.from('host_applications').select('id').eq('host_id', host.id).single(),
  );
  const office = createClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false },
  });
  await office.auth.signInWithPassword({ email: 'admin@storage.test', password: 'password123' });
  must(
    await office.rpc('add_host_stay', {
      p_application_id: application!.id,
      p_email: renter.email,
      p_practice: true,
    }),
  );
  const [bin1, bin2, own] = [newCode(), newCode(), newCode()];
  must(await svc.from('labels').insert([bin1, bin2, own].map((code) => ({ code }))));

  await page.addInitScript(() => {
    Object.assign(globalThis, {
      BarcodeDetector: class {
        detect() {
          return Promise.resolve([]);
        }
      },
    });
  });
  await signIn(page, host.email);
  const button = (name: string | RegExp) =>
    page.getByRole('button', { name }).filter({ visible: true });
  await expect(button('Start intake')).toHaveCount(0);
  await button(/^Crawlspace/).click();

  // Nothing before the training.
  await button(/^Remy/).click();
  await expect(page.getByText('Finish the training first.')).toBeVisible();
  await button('Back').click();
  await button('Start the training').click();
  await shot(page, 'training');
  for (let i = 0; i < 4; i++) await button('Next').click();
  await button('I have read it all').click();
  await expect(page.getByText('0 of 2 bins and 0 of 1 large thing in use.')).toBeVisible();

  // A new bin with two things.
  await button(/^Remy/).click();
  await button('Take something in').click();
  await shot(page, 'where');
  await typeCode(page, bin1);
  await button('Yes, a new bin').click();
  await button('Take the photo').click();
  await page.getByLabel('Name').fill('Camping tent');
  await shot(page, 'name');
  await button('Save').click();
  await button('Next thing in the same bin').click();
  await button('Take the photo').click();
  await page.getByLabel('Name').fill('Wrong thing');
  await button('Save').click();
  await expect(page.getByText('Wrong thing is in the new bin.')).toBeVisible();

  // Something large, first with a label that is in use.
  await button('Next thing somewhere else').click();
  await button('It is too big for a bin').click();
  await typeCode(page, bin1);
  await expect(page.getByText('That label is on Bin 1. Scan a new one.')).toBeVisible();
  await typeCode(page, own);
  await button('Take the photo').click();
  await page.getByLabel('Name').fill('Kayak');
  await button('Save').click();
  await expect(page.getByText('Kayak is outside the bins.')).toBeVisible();
  await button('Done').click();
  await expect(page.getByText('3 things in all.')).toBeVisible();
  await shot(page, 'stay');
  await expect(page.getByText(/\$/)).toHaveCount(0);

  // Rename it, move it to a second bin, and take the mistake back.
  await button(/^Camping tent/).click();
  await expect(page.getByLabel('Photo of Camping tent')).toBeVisible();
  await shot(page, 'thing');
  await page.getByLabel('Name', { exact: true }).filter({ visible: true }).fill('Blue tent');
  await button('Save the name').click();
  await expect(page.getByText('Name saved.')).toBeVisible();
  await button('Move it').click();
  await typeCode(page, bin2);
  await button('Yes, a new bin').click();
  await expect(page.getByText('In Bin 2')).toBeVisible();
  await button('Back').click();
  await button(/^Wrong thing/).click();
  await button('Added by mistake').click();
  await button('Yes, take it off').click();
  await expect(page.getByText('2 things in all.')).toBeVisible();

  // The renter has them, with photos.
  const { data: theirs } = must(
    await renter.db
      .from('items')
      .select('title, status, item_photos(id)')
      .is('removed_at', null)
      .order('title'),
  );
  expect(theirs).toMatchObject([
    { title: 'Blue tent', status: 'stored', item_photos: [{}] },
    { title: 'Kayak', status: 'stored', item_photos: [{}] },
  ]);
});
