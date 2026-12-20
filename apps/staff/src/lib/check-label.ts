import { lookupLabel, type LabelLookup } from '@storage/api';
import { supabase } from './supabase';

/**
 * Ask the server what a label is, but never hold up the loop for more than a moment.
 * Returns null when there is no answer in time (no signal); the scan still counts and
 * the server checks it when the queue sends.
 */
export async function checkLabel(code: string, timeoutMs = 2500): Promise<LabelLookup | null> {
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
  const lookup = lookupLabel(supabase, code).catch(() => null);
  return Promise.race([lookup, timeout]);
}
