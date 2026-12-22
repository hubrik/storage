import { execSync } from 'node:child_process';
import { createStorageClient } from '@storage/api';

/** The other seeded customer, signed in outside the browser. */
export async function asJordan() {
  const status = JSON.parse(
    execSync('pnpm exec supabase status -o json', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }),
  ) as { API_URL: string; PUBLISHABLE_KEY: string };
  const db = createStorageClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false },
  });
  const { error } = await db.auth.signInWithPassword({
    email: 'jordan@storage.test',
    password: 'password123',
  });
  if (error) throw error;
  return db;
}
