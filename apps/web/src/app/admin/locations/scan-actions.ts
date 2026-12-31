'use server';
import {
  bindLabel,
  getSettings,
  lookupLabel,
  moveBinToShelf,
  moveItem,
  parseLabelCode,
  placePath,
  type StorageClient,
} from '@storage/api';
import { formatCents, TEAM_PLACE, teamLabelWord } from '@storage/core';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { MOVABLE } from '@/lib/movable';

const placeSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: z.enum(['bin', 'shelf', 'spot']),
  parent_id: z.uuid().nullable(),
  zone: z.enum(['front', 'back']).nullable(),
});
type Place = z.infer<typeof placeSchema>;

type Step = 'attach' | 'replace' | 'move_bin' | 'move_thing';
/** What scanning a code at a place would do, in words, for a person to confirm. */
export type ScanOffer = { step: Step; code: string; text: string; button: string };
export type ScanCheck = { ok: true; offer: ScanOffer } | { ok: false; message: string };
export type ScanDone = { ok: boolean; message: string };

const no = (message: string): ScanCheck => ({ ok: false, message });

/** Works out what a scanned code means here. Both the question and the answer go through this. */
async function check(
  supabase: StorageClient,
  placeId: string,
  typed: string,
): Promise<ScanCheck & { run?: () => Promise<string> }> {
  // Labels are printed as "K7MP Q2XZ". A handheld scanner types the whole web address.
  const code = parseLabelCode(typed.replace(/[\s-]/g, ''));
  if (!code) return no('Type the 8 letters and numbers printed under the QR code.');

  const [found, current, scanned] = await Promise.all([
    supabase
      .from('locations')
      .select('id, name, kind, parent_id, zone')
      .eq('id', placeId)
      .maybeSingle(),
    supabase
      .from('labels')
      .select('code')
      .eq('target_id', placeId)
      .is('retired_at', null)
      .maybeSingle(),
    lookupLabel(supabase, code),
  ]);
  if (found.error) throw found.error;
  if (current.error) throw current.error;
  const parsed = placeSchema.safeParse(found.data);
  if (!parsed.success) return no('That place was moved or removed. Reload the page.');
  const place: Place = parsed.data;
  const here = `${TEAM_PLACE[place.kind]} ${place.name}`;
  const ownCode = current.data?.code;

  if (!scanned.found) return no(`${code} is not one of our labels.`);
  if (scanned.retired) return no(`Label ${code} was replaced or used up. It no longer works.`);
  if (scanned.target_id === place.id) return no(`${code} is already the label on ${here}.`);

  if (!scanned.bound) {
    return {
      ok: true,
      offer: {
        step: ownCode ? 'replace' : 'attach',
        code,
        text: ownCode
          ? `${code} is a blank label. Use it for ${here}? Its label now is ${ownCode}, which will stop working.`
          : `${code} is a blank label. Put it on ${here}?`,
        button: ownCode ? 'Replace the label' : 'Attach label',
      },
      run: async () => {
        await bindLabel(supabase, code, place.kind, place.id);
        return `Attached ${code}. Stick that label on it.`;
      },
    };
  }

  if (scanned.target_type === 'item' && scanned.item_id) {
    const itemId = scanned.item_id;
    const title = scanned.title ?? 'Untitled item';
    if (scanned.status === 'in_transit')
      return no(`${title} is still on its way. Use Receive a pickup in the staff app.`);
    if (!scanned.status || !MOVABLE.includes(scanned.status))
      return no(`${title} is not in storage, or is on its way out, so it cannot be moved here.`);
    const { data: item, error } = await supabase
      .from('items')
      .select('location_id')
      .eq('id', itemId)
      .single();
    if (error) throw error;
    if (item.location_id === place.id) return no(`${title} is already in ${here}.`);
    const whose = scanned.owner_name ? ` (${scanned.owner_name})` : '';
    const from = placePath(scanned.path);
    // Its owner pays for a thing that stands on a shelf by itself, except on the front pick shelf.
    const price =
      place.kind === 'shelf' && place.zone !== 'front'
        ? ` There it costs its owner ${formatCents((await getSettings(supabase)).shelf_price_cents)} a month.`
        : '';
    return {
      ok: true,
      offer: {
        step: 'move_thing',
        code,
        text: `${title}${whose}${from ? ` is in ${from}` : ''}. Move it to ${here}?${price}`,
        button: 'Move it here',
      },
      run: async () => {
        await moveItem(supabase, itemId, place.id);
        return `Moved ${title} to ${here}.`;
      },
    };
  }

  if (scanned.target_type === 'bin' && scanned.target_id) {
    const bin = `Bin ${scanned.location_name}`;
    if (place.kind !== 'shelf')
      return no(`${bin} goes in a locker, not in a ${TEAM_PLACE[place.kind]}.`);
    const { data: row, error } = await supabase
      .from('locations')
      .select('parent_id')
      .eq('id', scanned.target_id)
      .single();
    if (error) throw error;
    if (row.parent_id === place.id) return no(`${bin} is already in ${here}.`);
    if (!ownCode)
      return no(
        `Locker ${place.name} has no label yet. Attach a blank one to it, then scan again.`,
      );
    const from = placePath(scanned.path);
    return {
      ok: true,
      offer: {
        step: 'move_bin',
        code,
        text: `${bin}${from ? ` is in ${from}` : ''}. Move it, with everything in it, to ${here}?`,
        button: 'Move it here',
      },
      run: async () => {
        await moveBinToShelf(supabase, code, ownCode);
        return `Moved ${bin} to ${here}.`;
      },
    };
  }

  return no(
    scanned.location_name
      ? `${code} is the label of ${teamLabelWord(scanned.target_type)} ${scanned.location_name}. Only bins and things can be moved.`
      : `${code} is already in use on something that cannot be moved here.`,
  );
}

const codeSchema = z.string().max(300);

/** Says what a code would do at this place. Changes nothing. */
export async function checkScan(placeId: string, code: string): Promise<ScanCheck> {
  const { supabase } = await requireTeam();
  const args = z.tuple([z.uuid(), codeSchema]).safeParse([placeId, code]);
  if (!args.success) return { ok: false, message: 'Check the code.' };
  try {
    const result = await check(supabase, ...args.data);
    return result.ok ? { ok: true, offer: result.offer } : result;
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
}

/** Does what checkScan offered, unless that is no longer what the code would do. */
export async function confirmScan(placeId: string, code: string, step: Step): Promise<ScanDone> {
  const { supabase } = await requireTeam();
  const args = z.tuple([z.uuid(), codeSchema]).safeParse([placeId, code]);
  if (!args.success) return { ok: false, message: 'Check the code.' };
  try {
    const result = await check(supabase, ...args.data);
    if (!result.ok) return result;
    if (!result.run || result.offer.step !== step)
      return { ok: false, message: 'Something changed since you scanned it. Scan it again.' };
    const message = await result.run();
    revalidatePath('/admin/locations');
    revalidatePath('/admin/locations/[id]', 'page');
    return { ok: true, message };
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
}
