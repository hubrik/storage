// A customer deletes their account: from the app, or from the web page the app stores ask for.
// The database takes their name out of the records; this then removes their photos, their card at
// Stripe and their sign-in. Every step is safe to run again, so a failed run is simply repeated:
// the sign-in goes last.
import { z } from 'npm:zod@4';
import { adminClient, getCaller } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { smallPathOf } from '../_shared/shrink.ts';
import { serve } from '../_shared/sentry.ts';
import { isStripeError, stripeClient } from '../_shared/stripe.ts';

type Db = ReturnType<typeof adminClient>;
const bodySchema = z.object({ confirm: z.literal(true) });

/** Their photos, in both buckets, a batch at a time. */
async function removePhotos(db: Db, customerId: string) {
  for (;;) {
    const { data, error } = await db
      .from('item_photos')
      .select('id, storage_path, items!inner(owner_id)')
      .eq('items.owner_id', customerId)
      .limit(100);
    if (error) throw new Error(error.message);
    if (data.length === 0) return;
    const full = data.map((p) => p.storage_path as string);
    // Both buckets hold a small copy next to each photo.
    const paths = [...full, ...full.map(smallPathOf)];
    for (const bucket of ['listing-photos', 'item-photos']) {
      const gone = await db.storage.from(bucket).remove(paths);
      if (gone.error) throw gone.error;
    }
    const deleted = await db
      .from('item_photos')
      .delete()
      .in(
        'id',
        data.map((p) => p.id),
      );
    if (deleted.error) throw new Error(deleted.error.message);
  }
}

/** The receipts of their things, a batch at a time. */
async function removeReceipts(db: Db, customerId: string) {
  for (;;) {
    const { data, error } = await db
      .from('item_receipts')
      .select('id, storage_path, items!inner(owner_id)')
      .eq('items.owner_id', customerId)
      .limit(100);
    if (error) throw new Error(error.message);
    if (data.length === 0) return;
    const gone = await db.storage
      .from('receipts')
      .remove(data.map((r) => r.storage_path as string));
    if (gone.error) throw gone.error;
    const deleted = await db
      .from('item_receipts')
      .delete()
      .in(
        'id',
        data.map((r) => r.id),
      );
    if (deleted.error) throw new Error(deleted.error.message);
  }
}

/** The pictures of their places at home, a batch at a time. */
async function removePlacePhotos(db: Db, customerId: string) {
  for (;;) {
    const { data, error } = await db
      .from('locations')
      .select('id, photo_path')
      .eq('owner_id', customerId)
      .not('photo_path', 'is', null)
      .limit(100);
    if (error) throw new Error(error.message);
    if (data.length === 0) return;
    const gone = await db.storage
      .from('place-photos')
      .remove(data.map((p) => p.photo_path as string));
    if (gone.error) throw gone.error;
    const cleared = await db
      .from('locations')
      .update({ photo_path: null })
      .in(
        'id',
        data.map((p) => p.id),
      );
    if (cleared.error) throw new Error(cleared.error.message);
  }
}

/** Their pictures for hosts, but not those of something that went wrong: an insurer can still ask for them. */
async function removeHostPhotos(db: Db, customerId: string) {
  const kept = await db.rpc('host_photos_to_keep', { p_customer_id: customerId });
  if (kept.error) throw kept.error;
  const keep = new Set<string>(kept.data);
  for (;;) {
    const { data, error } = await db.storage
      .from('host-photos')
      .list(customerId, { limit: keep.size + 100 });
    if (error) throw error;
    const paths = data.map((f) => `${customerId}/${f.name}`).filter((p) => !keep.has(p));
    if (paths.length === 0) return;
    const gone = await db.storage.from('host-photos').remove(paths);
    if (gone.error) throw gone.error;
  }
}

serve('delete-account', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);

  const db = adminClient();
  const caller = await getCaller(req, db);
  if (!caller) return errorResponse('Sign in first', 401);
  if (caller.role !== 'customer')
    return errorResponse('Team accounts are removed by an admin', 403);
  // An AI that was misled could lock the person out this way.
  if (caller.viaAi)
    return errorResponse('Delete the account yourself, at stor.ist/delete-account', 403);
  if (!bodySchema.safeParse(await req.json().catch(() => null)).success)
    return errorResponse('Confirm that you want to delete the account', 400);

  const erased = await db.rpc('erase_account', { p_customer_id: caller.id });
  if (erased.error) {
    if (erased.error.hint === 'blocked') return errorResponse(erased.error.message, 409);
    console.error('delete-account', erased.error);
    return errorResponse('Could not delete the account. Try again in a minute.', 500);
  }

  try {
    const { data: profile, error } = await db
      .from('profiles')
      .select('stripe_customer_id')
      .eq('id', caller.id)
      .single();
    if (error) throw new Error(error.message);
    if (profile.stripe_customer_id) {
      try {
        await stripeClient().customers.del(profile.stripe_customer_id);
      } catch (e) {
        // Already gone, from a run that stopped later on.
        if (!(isStripeError(e) && e.code === 'resource_missing')) throw e;
      }
    }
    await removePhotos(db, caller.id);
    await removeReceipts(db, caller.id);
    await removePlacePhotos(db, caller.id);
    await removeHostPhotos(db, caller.id);
    // Soft: bills and sales still point at this id. It clears the email and ends every sign-in.
    const gone = await db.auth.admin.deleteUser(caller.id, true);
    if (gone.error) throw gone.error;
    return json({ deleted: true });
  } catch (e) {
    console.error('delete-account', e);
    return errorResponse('Your account is partly deleted. Try again in a minute to finish.', 502);
  }
});
