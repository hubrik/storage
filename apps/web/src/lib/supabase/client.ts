'use client';
import { createBrowserClient } from '@supabase/ssr';
import type { Database } from '@storage/api';
import { env } from '../env';

export function createClient() {
  return createBrowserClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
}
