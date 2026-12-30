// Labels in front of the camera: which one it sees, and what is behind it.
import { lookupLabel, parseLabelCode } from '@storage/api';
import { useIsFocused, type Href } from 'expo-router';
import { useEffect, useRef } from 'react';
import { supabase } from './supabase';
import { tapped } from './tap';

/** The camera reads the same label many times a second. */
const AGAIN_MS = 2500;

/** Reads what the camera sees. `onOther` is for a code that is not one of our labels. */
export function useLabelReader(onLabel: (code: string) => void, onOther?: () => void) {
  const last = useRef<{ data: string; at: number }>(undefined);
  const open = useIsFocused();
  // Back from what the label opened, the phone may still point at it.
  useEffect(() => {
    if (open && last.current) last.current.at = Date.now();
  }, [open]);
  return (data: string) => {
    const now = Date.now();
    if (last.current?.data === data && now - last.current.at < AGAIN_MS) return;
    last.current = { data, at: now };
    const code = parseLabelCode(data);
    if (!code) return onOther?.();
    tapped();
    onLabel(code);
  };
}

export type Behind = { open: Href } | { blank: true } | { problem: string };

/** What a label is on: something to open, nothing yet, or something that is not theirs. */
export async function behindLabel(code: string): Promise<Behind> {
  const found = await lookupLabel(supabase, code);
  if (!found.found) return { problem: 'We do not know that label.' };
  if (found.item_id) return { open: { pathname: '/item/[id]', params: { id: found.item_id } } };
  if (found.own_place && found.target_id)
    return { open: { pathname: '/places/[id]', params: { id: found.target_id } } };
  if (found.bound) return { problem: 'That label is on something that is not yours.' };
  return { blank: true };
}
