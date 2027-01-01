// A customer connects their own AI, and it does for them what they can do. The AI here is the official
// MCP client, which finds its way in by itself, as Claude and ChatGPT do.
import { execSync } from 'node:child_process';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createStorageClient } from '@storage/api';
import { TestAi } from './ai-client';
import { signIn } from './auth';
import { giveCard, newHost, newStay } from '../../staff/e2e/people';

const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; SECRET_KEY: string; PUBLISHABLE_KEY: string };
const client = (key: string) =>
  createStorageClient(status.API_URL, key, { auth: { persistSession: false } });
const svc = client(status.SECRET_KEY);

async function setPlan(id: string, unlimited: boolean) {
  const { error } = await svc
    .from('profiles')
    .update({ onboarded_at: new Date().toISOString(), home_unlimited: unlimited })
    .eq('id', id);
  expect(error).toBeNull();
}

async function customer(name: string, unlimited: boolean) {
  const email = `${name.toLowerCase()}-${Date.now()}@storage.test`;
  const made = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: `${name} Connects` },
  });
  expect(made.error).toBeNull();
  const id = made.data.user!.id;
  await setPlan(id, unlimited);
  return { id, email };
}

async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
}

test('an AI is connected, works at home, and is disconnected', async ({ page }) => {
  test.setTimeout(120_000);
  const { id, email } = await customer('Ina', true);

  const ai = new TestAi('Claude');
  await signIn(page, email, await ai.ask());
  await expect(
    page.getByRole('heading', { name: 'Let Claude work with your account?' }),
  ).toBeVisible();
  await expect(page.getByText('ai.example.com')).toBeVisible();
  await accessible(page);
  await ai.connect(await ai.answer(page, 'Yes, connect Claude'));

  // It lists a house.
  const home = (await ai.call('add_place', { kind: 'place', name: 'House' })).data;
  const garage = (
    await ai.call('add_place', { kind: 'area', name: 'Garage', in_place_id: home.id })
  ).data;
  const added = await ai.call('add_things_at_home', {
    place_id: garage.id,
    things: [{ name: 'Red kayak', size: 'large', worth: 400 }, { name: 'Paddle' }],
  });
  expect(added.failed, added.words).toBe(false);
  const [kayak, paddle] = added.data.things as { id: string }[];
  expect((await ai.call('find_things')).words).toContain('Red kayak');
  // At home is not in storage with us.
  expect((await ai.call('find_things', { how_it_is: 'stored' })).data.total).toBe(0);
  expect((await ai.call('find_things', { where: 'with_us' })).data.total).toBe(0);
  expect((await ai.call('find_things', { where: 'own' })).data.total).toBe(2);
  expect((await ai.call('list_places')).words).toContain('Garage');
  await ai.call('edit_thing', { id: paddle!.id, name: 'Long paddle' });
  await ai.call('tag_things', { ids: [paddle!.id], add: ['repair', 'sell'], remove: ['sell'] });
  expect((await ai.call('find_things', { tag: 'repair' })).words).toContain('Long paddle');
  expect((await ai.call('find_things', { tag: 'sell' })).words).not.toContain('Long paddle');

  // Sold by the person, on their own account elsewhere, and back again.
  const words = (await ai.call('get_words_to_post', { id: paddle!.id })).data;
  expect(words.sites).toContainEqual(
    expect.objectContaining({ site: 'kijiji', title: 'Long paddle' }),
  );
  for (const at of [{ site: 'kijiji' }, { site: 'other', site_name: 'Paddle club' }])
    await ai.call('note_own_sale', { id: paddle!.id, what: 'posted', ...at });
  const sale = await ai.call('note_own_sale', {
    id: paddle!.id,
    what: 'sold',
    site: 'kijiji',
    price: 20,
  });
  expect(sale.data.still_to_take_down_on).toEqual(['Paddle club']);
  expect((await ai.call('find_things', { worth_a_look: 'still_posted' })).words).toContain(
    'Long paddle',
  );
  const off = { id: paddle!.id, what: 'taken_down', site: 'other', site_name: 'paddle club' };
  expect((await ai.call('note_own_sale', off)).failed).toBe(false);
  await ai.call('note_own_sale', { id: paddle!.id, what: 'not_sold_after_all' });
  expect((await ai.call('find_things', { where: 'own' })).data.total).toBe(2);

  // In our own shop from home: after a yes, and out again.
  await svc
    .from('item_photos')
    .insert({ item_id: paddle!.id, storage_path: `${paddle!.id}/shop.jpg`, kind: 'customer_pre' });
  const forSale = {
    id: paddle!.id,
    title: 'Long paddle',
    description: 'Two parts.',
    category: 'outdoors',
    condition: 'good',
    price: 20,
    shipping: 5,
  };
  const put = await ai.call('sell_from_home', forSale);
  expect(put.words).toContain('they get $23');
  expect((await ai.call('search_shop', { query: 'Long paddle' })).words).not.toContain(paddle!.id);
  const listed = await ai.call('sell_from_home', {
    ...forSale,
    confirm_code: put.data.confirm_code,
  });
  expect(listed.failed, listed.words).toBe(false);
  expect((await ai.call('get_shop_item', { id: paddle!.id })).data.shipping_in_canada).toBe('$5');
  expect((await ai.call('find_things')).words).toContain('$20, $5 shipping');
  await ai.call('take_out_of_shop', { id: paddle!.id });
  expect((await ai.call('get_shop_item', { id: paddle!.id })).failed).toBe(true);

  // To the team and back, each after a yes.
  await svc.from('profiles').update({ team_name: 'The Inas' }).eq('id', id);
  for (const [name, the_team] of [
    ['The Inas', true],
    ['this person', false],
  ] as const) {
    const to = (await ai.call('get_thing', { id: kayak!.id })).data;
    expect(to.can_be_given_to).toEqual([{ owner_id: id, the_team, name }]);
    const give = { id: kayak!.id, owner_id: id, the_team };
    const asked = await ai.call('change_owner', give);
    expect(asked.data.ask_the_person).toContain('Red kayak');
    await ai.call('change_owner', { ...give, confirm_code: asked.data.confirm_code });
    const now = (await ai.call('get_thing', { id: kayak!.id })).data;
    expect(now.belongs_to).toBe(name);
  }

  // In a shared house, what is the person's own is listed with the rest, and says so.
  await svc.from('locations').update({ shared: true }).eq('owner_id', id);
  const house = await ai.call('find_things', { all_in_team_spaces: true });
  expect(house.data.things).toContainEqual(
    expect.objectContaining({ name: 'Red kayak', belongs_to: 'the person' }),
  );
  // A bin there can be the person's own.
  const bin = (await ai.call('add_place', { kind: 'bin', name: 'Bin 7', in_place_id: home.id }))
    .data;
  const offer = await ai.call('change_bin_owner', { place_id: bin.id });
  expect(offer.words).toContain(`this person (owner_id ${id})`);
  const take = { place_id: bin.id, owner_id: id };
  const sure = await ai.call('change_bin_owner', take);
  expect(sure.data.ask_the_person).toContain('Make Bin 7 their own');
  await ai.call('change_bin_owner', { ...take, confirm_code: sure.data.confirm_code });
  expect((await ai.call('list_places')).data).toContainEqual(
    expect.objectContaining({ name: 'Bin 7', belongs_to: 'this person' }),
  );
  await svc.from('locations').update({ shared: false }).eq('owner_id', id);

  // The person sees it on the website.
  await page.goto('/stuff');
  await expect(page.getByText('Red kayak').first()).toBeVisible();
  await expect(page.getByText('Long paddle').first()).toBeVisible();

  // What cannot be undone waits for a yes, and a yes is for that one thing.
  const first = await ai.call('delete_thing', { id: paddle!.id });
  expect(first.data).toMatchObject({ done: false });
  expect(first.data.ask_the_person).toContain('Long paddle');
  const confirm_code = first.data.confirm_code as string;
  const other = await ai.call('delete_thing', { id: kayak!.id, confirm_code });
  expect(other.data).toMatchObject({ done: false });
  const removed = await ai.call('delete_thing', { id: paddle!.id, confirm_code });
  expect(removed.words).toBe('Deleted.');
  const left = (await ai.call('find_things')).data.things as { name: string }[];
  expect(left.map((t) => t.name)).toEqual(['Red kayak']);

  // Somebody else's things are out of reach.
  const { data: theirs } = await svc.from('items').select('id').neq('owner_id', id).limit(1);
  expect((await ai.call('edit_thing', { id: theirs![0]!.id, name: 'Mine' })).failed).toBe(true);

  // It applies to be a host for them, after a yes, and only when they are invited.
  expect((await ai.call('get_hosting')).data).toMatchObject({ can_apply: false });
  await svc.from('profiles').update({ host_invited: true }).eq('id', id);
  const space = {
    place_id: garage.id,
    address: '3 Test Street, Nelson',
    about: 'Dry, with a lock on the door.',
    times: 'Saturdays 9 to 12',
    bin_price: 17.5,
  };
  expect((await ai.call('apply_to_host', { ...space, address: '' })).words).toContain(
    'Give the address',
  );
  const apply = await ai.call('apply_to_host', space);
  expect(apply.data.ask_the_person).toContain('$17.50 a month for a bin');
  expect((await ai.call('get_hosting')).data.application).toBeNull();
  await ai.call('apply_to_host', { ...space, confirm_code: apply.data.confirm_code });
  expect((await ai.call('get_hosting')).data.application).toMatchObject({
    place: 'Garage',
    state: 'We are checking your application',
  });
  await ai.call('set_host_times', {
    days: [{ day: 'Saturday', opens: '09:00', closes: '12:00' }],
  });
  const helper = { name: 'Hal', email: 'hal@storage.test' };
  const add = await ai.call('add_host_helper', helper);
  await ai.call('add_host_helper', { ...helper, confirm_code: add.data.confirm_code });
  expect((await ai.call('get_hosting')).data.application).toMatchObject({
    opening_times: ['Saturday 9 am to 12 pm'],
    helpers: [{ name: 'Hal', how: 'We still have to check them.' }],
  });
  const stop = await ai.call('stop_hosting');
  await ai.call('stop_hosting', { confirm_code: stop.data.confirm_code });
  expect((await ai.call('get_hosting')).data).toMatchObject({ can_apply: true, application: null });

  // It stores something with a host for them, after a yes to the price and the rules. The code for the
  // door stays on their own page.
  const host = await newHost('Hedda');
  await svc.from('profiles').update({ host_renter_invited: true }).eq('id', id);
  const found = (await ai.call('find_hosts', { bins: 2, large_things: 0 })).data as unknown as {
    host_id: string;
    price: string;
  }[];
  expect(found.find((h) => h.host_id === host.applicationId)?.price).toContain('$30 a month');
  const times = (await ai.call('list_host_times', { host_id: host.applicationId }))
    .data as unknown as { times: { starts_at: string }[] }[];
  const request = {
    host_id: host.applicationId,
    bins: 2,
    large_things: 0,
    what: 'Winter clothes',
    starts_at: times[1]!.times[0]!.starts_at,
  };
  const wants = await ai.call('ask_host', request);
  await giveCard(id);
  expect(wants.data.ask_the_person).toContain('Your storage contract is with the host');
  const askedFor = await ai.call('ask_host', {
    ...request,
    confirm_code: wants.data.confirm_code,
  });
  await host.db.rpc('answer_host_visit', {
    p_visit_id: askedFor.data.visit_id,
    p_yes: true,
    p_words: '',
  });
  const stored = await ai.call('get_host_storage');
  expect(stored.words).toContain('Hedda said yes');
  const { data: visit } = await svc
    .from('host_visits')
    .select('code')
    .eq('id', askedFor.data.visit_id as string)
    .single();
  expect(visit!.code).toMatch(/^\d{6}$/);
  expect(stored.words).not.toContain(visit!.code);
  const visit_id = askedFor.data.visit_id;
  const callOff = await ai.call('cancel_host_visit', { visit_id });
  await ai.call('cancel_host_visit', { visit_id, confirm_code: callOff.data.confirm_code });
  expect((await ai.call('get_host_storage')).words).toContain('You called it off');

  // Something they store there is damaged: it tells us after a yes, and takes it back.
  const { data: me } = await svc.from('profiles').select('email').eq('id', id).single();
  await svc.from('host_stays').delete().eq('renter_id', id);
  const stay = await newStay(
    host,
    { id, email: me!.email } as Parameters<typeof newStay>[1],
    false,
  );
  const trouble = {
    storage_id: stay.stayId,
    kind: 'damaged',
    thing_ids: [stay.coat],
    what_happened: 'The coat is wet.',
    asks_dollars: 80,
  };
  const tell = await ai.call('report_host_problem', trouble);
  expect(tell.data.ask_the_person).toContain('Something is damaged (Coat), with Hedda');
  expect(tell.data.ask_the_person).toContain('nobody is paid or charged');
  await ai.call('report_host_problem', { ...trouble, confirm_code: tell.data.confirm_code });
  const told = (await ai.call('get_host_problems')).data as unknown as {
    problems: { problem_id: string; how: string; about: string[] }[];
  };
  expect(told.problems).toMatchObject([{ how: 'We are looking at it', about: ['Coat'] }]);
  const problem_id = told.problems[0]!.problem_id;
  const takeBack = await ai.call('withdraw_host_problem', { problem_id });
  await ai.call('withdraw_host_problem', {
    problem_id,
    confirm_code: takeBack.data.confirm_code,
  });
  expect((await ai.call('get_host_problems')).words).toContain('Taken back');
  const review = { storage_id: stay.stayId, stars: 5, words: 'Kind.' };
  const stars = await ai.call('review_host_stay', review);
  await ai.call('review_host_stay', { ...review, confirm_code: stars.data.confirm_code });
  expect((await ai.call('get_host_problems')).words).toContain('Kind.');

  // Without the plan it is told so. With the plan again it goes on.
  await setPlan(id, false);
  const refused = await ai.call('find_things').catch((e: Error) => ({ words: e.message }));
  expect(refused.words).toContain('Unlimited plan');
  await setPlan(id, true);
  expect((await ai.call('find_things')).failed).toBe(false);

  await page.goto('/account/ai');
  await accessible(page);
  await page.getByRole('button', { name: 'Disconnect' }).click();
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeHidden();
  // Its token would be good for up to an hour more, and is refused at once.
  const direct = await fetch(`${status.API_URL}/rest/v1/items?select=id`, {
    headers: {
      apikey: status.PUBLISHABLE_KEY,
      authorization: `Bearer ${ai.tokens!.access_token}`,
    },
  });
  expect(direct.status).toBe(401);
  await expect(ai.call('find_things')).rejects.toThrow();
});

test('an AI sells and books a delivery, after the price and a yes', async ({ page }) => {
  test.setTimeout(120_000);
  const { data: maya } = await svc
    .from('profiles')
    .select('id, home_unlimited')
    .eq('email', 'maya@storage.test')
    .single();
  await setPlan(maya!.id, true);
  try {
    const ai = new TestAi('Claude');
    await signIn(page, 'maya@storage.test', await ai.ask());
    await ai.connect(await ai.answer(page, 'Yes, connect Claude'));

    const { things } = (await ai.call('find_things')).data;
    const bike = things.find((t: { name: string }) => t.name === "Kids' bike");
    // What is for sale is in storage with us as well.
    const withUs = (await ai.call('find_things', { where: 'with_us' })).data.things;
    expect(withUs).toContainEqual(bike);
    const stored = (await ai.call('find_things', { how_it_is: 'stored' })).data.things;
    expect(stored.length).toBeGreaterThan(0);
    expect(withUs).toEqual(expect.arrayContaining(stored));
    const { data: before } = await svc
      .from('items')
      .select('list_price, floor_price')
      .eq('id', bike.id)
      .single();
    const price = before!.list_price! / 100 + 5;
    const sale = { id: bike.id, price, lowest_price: price - 10 };
    const offer = await ai.call('sell_thing', sale);
    expect(offer.data.ask_the_person).toContain(`$${price}`);
    // Another price needs another yes.
    const { confirm_code } = offer.data;
    const cheap = await ai.call('sell_thing', {
      id: bike.id,
      price: 1,
      lowest_price: 1,
      confirm_code,
    });
    expect(cheap.data.done).toBe(false);
    const sold = await ai.call('sell_thing', { ...sale, confirm_code });
    expect(sold.failed, sold.words).toBe(false);
    expect((await ai.call('get_thing', { id: bike.id })).words).toContain(`$${price}`);

    // Other tests count on the price it had.
    const back = {
      id: bike.id,
      price: before!.list_price! / 100,
      lowest_price: before!.floor_price! / 100,
    };
    const again = await ai.call('sell_thing', back);
    await ai.call('sell_thing', { ...back, confirm_code: again.data.confirm_code });
    expect((await ai.call('get_thing', { id: bike.id })).data.price).toBe(bike.price);

    const { bins, days } = (await ai.call('get_delivery')).data;
    const trip = {
      bin_ids: [bins[0].bin_id],
      date: days[0].days.at(-1),
      address: '1 Baker St, Nelson',
    };
    const quote = await ai.call('book_delivery', trip);
    expect(quote.data.ask_the_person).toContain('$20');
    const booked = await ai.call('book_delivery', {
      ...trip,
      confirm_code: quote.data.confirm_code,
    });
    expect(booked.failed, booked.words).toBe(false);
    const cancelled = await ai.call('cancel_delivery', { delivery_id: booked.data.delivery_id });
    expect(cancelled.words).toBe('Cancelled.');
  } finally {
    await setPlan(maya!.id, maya!.home_unlimited);
  }
});

test('without the plan, or without a yes, no AI comes in', async ({ page }) => {
  test.setTimeout(90_000);
  const { id, email } = await customer('Fay', false);
  const ai = new TestAi('Claude');
  await signIn(page, email, await ai.ask());
  await expect(page.getByRole('link', { name: /Unlimited/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Yes/ })).toHaveCount(0);
  await accessible(page);
  await page.goto('/account/ai');
  await expect(page.getByText('/mcp')).toHaveCount(0);
  await accessible(page);

  await setPlan(id, true);
  await page.goto(await ai.ask());
  expect((await ai.answer(page, 'No')).get('error')).toBe('access_denied');

  // The website's own sign-in is no way in for an AI.
  const { data } = await client(status.PUBLISHABLE_KEY).auth.signInWithPassword({
    email,
    password: 'password123',
  });
  const answer = await fetch('http://localhost:3100/mcp', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${data.session!.access_token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  expect(answer.status).toBe(401);
});
