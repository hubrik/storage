import {
  createClient,
  type SupabaseClient,
  type SupabaseClientOptions,
} from '@supabase/supabase-js';
import type { Database } from './database.types';

export type StorageClient = SupabaseClient<Database>;

/** One typed client factory for every app; each app supplies its own auth storage. */
export function createStorageClient(
  url: string,
  publishableKey: string,
  options?: SupabaseClientOptions<'public'>,
): StorageClient {
  if (!url || !publishableKey) throw new Error('Supabase URL and publishable key are required');
  return createClient<Database>(url, publishableKey, options);
}
