// Integration tests run against the local Supabase stack (`pnpm db:start`).
import { execSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '../src/database.types';

type Status = { API_URL: string; PUBLISHABLE_KEY: string; SECRET_KEY: string };
const status = JSON.parse(
  execSync('pnpm exec supabase status -o json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as Status;

export const API_URL = status.API_URL;
export const PUBLISHABLE_KEY = status.PUBLISHABLE_KEY;
/** The service key, for calling scheduled-job functions as the scheduler does. */
export const SECRET_KEY = status.SECRET_KEY;

export function anonClient() {
  return createClient<Database>(API_URL, PUBLISHABLE_KEY, { auth: { persistSession: false } });
}

/** Service client for test setup and assertions only. */
export function serviceClient() {
  return createClient<Database>(API_URL, status.SECRET_KEY, { auth: { persistSession: false } });
}

/** Seeded users all have the password "password123". */
export async function signedIn(email: string) {
  const db = anonClient();
  const { error } = await db.auth.signInWithPassword({ email, password: 'password123' });
  if (error) throw error;
  return db;
}

/** What was written down about the newest answers from the AI, the last one first. */
export async function lastAiUses(n: number) {
  const { data, error } = await serviceClient()
    .from('ai_uses')
    .select('kind, asked_by, owner_id, model, input_tokens, output_tokens, cost_usd_micros')
    .order('id', { ascending: false })
    .limit(n);
  if (error) throw new Error(error.message);
  return data;
}
