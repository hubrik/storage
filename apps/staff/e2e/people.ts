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

/** Someone who accepted the agreement and said yes to our team using AI, signed in outside the browser. */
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
  const { error: aiError } = await customer.rpc('set_ai_choices', {
    p_suggest: false,
    p_auto: false,
    p_team: true,
  });
  if (aiError) throw aiError;
  return { id: made.user.id, name, email, db: customer };
}
