// The people in these tests: the seeded driver, and new customers.
import { createClient } from '@supabase/supabase-js';
import { execSync } from 'node:child_process';
import type { Page } from '@playwright/test';

const MAILPIT = 'http://127.0.0.1:55324';
export const DRIVER = 'driver@storage.test';
export const DRIVER_ID = '00000000-0000-4000-a000-000000000003';
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const newCode = () =>
  Array.from({ length: 8 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');

export const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as { API_URL: string; PUBLISHABLE_KEY: string; SECRET_KEY: string };
export const admin = () =>
  createClient(status.API_URL, status.SECRET_KEY, { auth: { persistSession: false } });

async function latestCode(email: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const list = (await (await fetch(`${MAILPIT}/api/v1/messages`)).json()) as {
      messages: { ID: string; To: { Address: string }[] }[];
    };
    const msg = list.messages.find((m) => m.To.some((t) => t.Address === email));
    if (msg) {
      const body = (await (await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`)).json()) as {
        Text: string;
      };
      const code = /\b(\d{6})\b/.exec(body.Text)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('No sign-in code arrived');
}

export async function signIn(page: Page, email: string) {
  await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' });
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await page.getByLabel('6-digit code').fill(await latestCode(email));
}

/** Someone who has accepted the agreement, signed in outside the browser. */
export async function newCustomer(called: string) {
  const svc = admin();
  const name = `${called} ${Date.now().toString(36)}`;
  const email = `${name.replace(' ', '-').toLowerCase()}@storage.test`;
  const { data: made, error: userError } = await svc.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { full_name: name },
  });
  if (userError) throw userError;
  const customer = createClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false },
  });
  await customer.auth.signInWithPassword({ email, password: 'password123' });
  const { data: agreement, error: agreementError } = await svc
    .from('legal_documents')
    .select('version')
    .eq('kind', 'agreement')
    .order('version', { ascending: false })
    .limit(1)
    .single();
  if (agreementError) throw agreementError;
  await customer.rpc('accept_agreement', { p_version: agreement.version as number });
  return { id: made.user.id, name, email, db: customer };
}

/** As Stripe tells us about it. It takes a card to ask a host. */
export async function giveCard(id: string) {
  const { error } = await admin()
    .from('profiles')
    .update({
      stripe_customer_id: `cus_${id}`,
      stripe_payment_method_id: 'pm_test',
      card_brand: 'visa',
      card_last4: '4242',
    })
    .eq('id', id);
  if (error) throw error;
}

/** A host that is approved, trained and in the list, with a crawlspace that is open every day. */
export async function newHost(called: string) {
  const svc = admin();
  const host = await newCustomer(called);
  const ok = ({ error }: { error: unknown }) => {
    if (error) throw error;
  };
  ok(
    await svc
      .from('profiles')
      .update({ host_invited: true, payouts_ready: true })
      .eq('id', host.id),
  );
  const home = crypto.randomUUID();
  const room = crypto.randomUUID();
  ok(await host.db.rpc('add_own_place', { p_id: home, p_kind: 'site', p_name: 'House' }));
  ok(
    await host.db.rpc('add_own_place', {
      p_id: room,
      p_kind: 'locker',
      p_name: 'Crawlspace',
      p_parent_id: home,
    }),
  );
  ok(
    await host.db.rpc('save_host_application', {
      p_location_id: room,
      p_address: '9 Test Street, Nelson',
      p_about: 'Dry, with a lock on the door.',
      p_times: 'Every day',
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
  ok(
    await host.db.rpc('save_host_times', {
      p_times: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        opens: '09:00',
        closes: '17:00',
      })),
    }),
  );
  ok(
    await host.db.rpc('save_host_listing', {
      p_area: 'Uphill, Nelson',
      p_intro: 'A dry crawlspace with a lock on the door.',
    }),
  );
  const { data, error } = await svc
    .from('host_applications')
    .update({ trained_at: new Date().toISOString() })
    .eq('host_id', host.id)
    .select('id')
    .single();
  if (error) throw error;
  const applicationId = data.id as string;
  const office = createClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false },
  });
  await office.auth.signInWithPassword({ email: 'admin@storage.test', password: 'password123' });
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Vancouver' });
  const ends = `${Number(today.slice(0, 4)) + 1}-06-30`;
  for (const kind of [
    'identity',
    'criminal_record',
    'right_to_use',
    'zoning',
    'insurance',
    'visit',
    'training',
  ])
    ok(
      await office.rpc('record_host_check', {
        p_id: applicationId,
        p_kind: kind,
        p_passed: true,
        p_checked_on: today,
        p_expires_on: ['criminal_record', 'zoning', 'insurance'].includes(kind) ? ends : undefined,
      }),
    );
  ok(await office.rpc('approve_host', { p_id: applicationId }));
  return { ...host, applicationId };
}

/**
 * Someone who stores with a host: a bin with a coat and boots, and a kayak next to it. It starts as a
 * practice. For a real one the visit that brought them is written down after it.
 */
export async function newStay(
  host: Awaited<ReturnType<typeof newHost>>,
  renter: Awaited<ReturnType<typeof newCustomer>>,
  practice = true,
) {
  const ok = <T>({ data, error }: { data: T; error: unknown }) => {
    if (error) throw error;
    return data;
  };
  const office = createClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false },
  });
  await office.auth.signInWithPassword({ email: 'admin@storage.test', password: 'password123' });
  ok(
    await office.rpc('add_host_stay', {
      p_application_id: host.applicationId,
      p_email: renter.email,
      p_practice: true,
    }),
  );
  const svc = admin();
  const stay = ok(
    await svc.from('host_stays').select('id').eq('renter_id', renter.id).single(),
  ) as { id: string };
  const [bin, coat, boots, kayak] = [0, 1, 2, 3].map(() => crypto.randomUUID()) as [
    string,
    string,
    string,
    string,
  ];
  const [binLabel, kayakLabel] = [newCode(), newCode()];
  ok(await svc.from('labels').insert([{ code: binLabel }, { code: kayakLabel }]));
  ok(
    await host.db.rpc('host_add_bin', {
      p_stay_id: stay.id,
      p_bin_id: bin,
      p_label_code: binLabel,
    }),
  );
  for (const thing of [
    { p_item_id: coat, p_title: 'Coat', p_bin_id: bin },
    { p_item_id: boots, p_title: 'Boots', p_bin_id: bin },
    { p_item_id: kayak, p_title: 'Kayak', p_label_code: kayakLabel },
  ])
    ok(await host.db.rpc('host_take_in', { p_stay_id: stay.id, ...thing }));
  if (!practice) {
    ok(await svc.from('host_stays').update({ practice: false }).eq('id', stay.id));
    const now = new Date().toISOString();
    ok(
      await svc.from('host_visits').insert({
        id: crypto.randomUUID(),
        stay_id: stay.id,
        application_id: host.applicationId,
        kind: 'in',
        status: 'done',
        what: 'A coat, boots and a kayak',
        bins: 1,
        large: 1,
        starts_at: now,
        ended_at: now,
        code: '123456',
        rules_version: 3,
        bin_price_cents: 1500,
        large_price_cents: 2000,
        bin_intake_cents: 500,
        thing_intake_cents: 300,
      }),
    );
  }
  return { stayId: stay.id, bin, coat, boots, kayak, office };
}
