// A host reads the training, then takes in, moves and takes back a test renter's things.
import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { admin, giveCard, newCode, newCustomer, newHost, newStay, signIn, status } from './people';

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

test('a host answers, takes things in with a code and seals, and hands them back', async ({
  page,
}) => {
  const svc = admin();
  const host = await newHost('Hana');
  const renter = await newCustomer('Robin');
  await svc.from('profiles').update({ host_renter_invited: true }).eq('id', renter.id);
  await giveCard(renter.id);
  const label = newCode();
  must(await svc.from('labels').insert({ code: label }));
  const times = must(
    await renter.db.rpc('host_free_times', { p_application_id: host.applicationId }),
  ).data as string[];
  const visit = randomUUID();
  must(
    await renter.db.rpc('ask_host', {
      p_visit_id: visit,
      p_application_id: host.applicationId,
      p_what: 'Camping gear in one bin',
      p_bins: 1,
      p_large: 0,
      p_starts_at: times[0]!,
      p_photos: [],
      p_rules_version: 2,
    }),
  );
  /** They come now, with the code on their phone. */
  const arrive = async (id: string) => {
    const { data } = must(
      await svc
        .from('host_visits')
        .update({ starts_at: new Date().toISOString() })
        .eq('id', id)
        .select('code')
        .single(),
    );
    return data!.code as string;
  };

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
  await expect(page.getByText('Someone asks to store with you.')).toBeVisible();
  await button(/^Crawlspace/).click();
  await button(/^Robin/).click();
  await expect(page.getByText('Camping gear in one bin')).toBeVisible();
  await shot(page, 'visit-asked');
  await button('Yes, they can come').click();
  await expect(page.getByText('They can come. We told them.')).toBeVisible();

  // The code, wrong and right.
  const code = await arrive(visit);
  const field = page.getByLabel(/Type the code on their phone/);
  await field.fill(code === '000000' ? '111111' : '000000');
  await expect(page.getByText(/That is not the code/)).toBeVisible();
  await shot(page, 'visit-code');
  await field.fill(code);
  await button('Take something in').click();
  await typeCode(page, label);
  await button('Yes, a new bin').click();
  await button('Take the photo').click();
  await page.getByLabel('Name').fill('Tent');
  await button('Save').click();
  await button('Next thing in the same bin').click();
  await button('Take the photo').click();
  await page.getByLabel('Name').fill('Stove');
  await button('Save').click();
  await expect(page.getByText('Stove is in the new bin.')).toBeVisible();
  await button('Done').click();
  await expect(page.getByText('Put a new seal on Bin 1 first.')).toBeVisible();
  await page.getByLabel(/Close it with a new seal/).fill('a100');
  await shot(page, 'visit-seals');
  await button('Save seal A100').click();
  await expect(page.getByText('Closed with seal A100.')).toBeVisible();
  await button('Done, let Robin check it').click();
  await expect(page.getByText(/Now Robin checks it/)).toBeVisible();
  await shot(page, 'visit-checking');
  must(await renter.db.rpc('confirm_host_visit', { p_visit_id: visit, p_right: true }));
  await expect(page.getByText(/This visit is over/)).toBeVisible({ timeout: 15_000 });
  await button('Back').click();

  // Sealed: nothing moves until the next visit.
  await button(/^Robin/).click();
  await button(/^Tent/).click();
  await expect(page.getByText(/It stays as you both confirmed it/)).toBeVisible();
  await expect(button('Move it')).toHaveCount(0);
  await button('Back').click();
  await expect(page.getByText(/seal A100/)).toBeVisible();
  await button('Back').click();

  // Half of it goes back, and the bin gets a new seal.
  const storage = must(await renter.db.rpc('my_host_storage')).data as {
    stays: { id: string; things: { id: string; title: string }[] }[];
  };
  const stay = storage.stays[0]!;
  const collect = randomUUID();
  must(
    await renter.db.rpc('book_host_collection', {
      p_visit_id: collect,
      p_stay_id: stay.id,
      p_item_ids: [stay.things.find((t) => t.title === 'Tent')!.id],
      p_starts_at: times[2]!,
    }),
  );
  const second = await arrive(collect);
  await page.reload();
  await button(/^Robin.*Collects things/).click();
  await page.getByLabel(/Type the code on their phone/).fill(second);
  await expect(page.getByText('Is seal A100 whole, with that number?')).toBeVisible();
  await button('Yes, it is whole').click();
  await page.getByLabel(/Close it with a new seal/).fill('A101');
  await button('Save seal A101').click();
  await expect(page.getByText('Closed with seal A101.')).toBeVisible();
  await shot(page, 'visit-out');
  await button('Done, let Robin check it').click();
  await expect(page.getByText(/Now Robin checks it/)).toBeVisible();
  must(await renter.db.rpc('confirm_host_visit', { p_visit_id: collect, p_right: true }));
  const { data: tent } = must(
    await renter.db.from('items').select('status').eq('title', 'Tent').single(),
  );
  expect(tent!.status).toBe('returned');
});

test('a host does a surprise check', async ({ page }) => {
  const svc = admin();
  const host = await newHost('Hugo');
  const stay = await newStay(host, await newCustomer('Rory'));
  must(
    await stay.office.rpc('ask_host_check', {
      p_application_id: host.applicationId,
      p_practice: true,
    }),
  );
  await signIn(page, host.email);
  const button = (name: string | RegExp) =>
    page.getByRole('button', { name }).filter({ visible: true });
  await button(/^Crawlspace/).click();
  await button(/^Surprise check/).click();
  await expect(page.getByText(/^Write \w+ on a piece of paper/)).toBeVisible();
  await shot(page, 'check');
  await button(/^Bin 1/).click();
  await button('Take the photo').click();
  await expect(page.getByLabel('The photo you took')).toBeVisible();
  await button('Send it').click();
  await expect(page.getByText('Type the number that is on the seal.')).toBeVisible();
  await page.getByLabel('The number on the seal').fill('p100');
  await shot(page, 'check-bin');
  await button('Send it').click();
  await expect(
    page.getByText('Everything is done. We look at your photos and tell you.'),
  ).toBeVisible();
  const { data: check } = must(
    await svc
      .from('host_spot_checks')
      .select('status, host_spot_check_bins(seal_read, photo)')
      .eq('application_id', host.applicationId)
      .single(),
  );
  expect(check).toMatchObject({
    status: 'answered',
    host_spot_check_bins: [{ seal_read: 'P100', photo: expect.stringContaining(host.id) }],
  });
});
