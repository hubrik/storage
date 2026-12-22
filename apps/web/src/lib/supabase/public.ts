import 'server-only';
import { createStorageClient, type StorageClient } from '@storage/api';
import { env } from '../env';

/** The shop's client: a visitor with no session. Reads only what anyone may read. */
export function publicClient(): StorageClient {
  return createStorageClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
}

export function photoBase(): string {
  return env.NEXT_PUBLIC_SUPABASE_URL;
}
