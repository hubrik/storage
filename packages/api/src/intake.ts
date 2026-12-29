import { z } from 'zod';
import type { QueueOp, SendResult, Sorted } from '@storage/core';
import { invoke } from './billing';
import type { StorageClient } from './client';
import type { Tables } from './database.types';

export type Customer = Tables<'profiles'>;

/** Find customers by name, email or phone for the start of an intake session. */
export async function searchCustomers(
  db: StorageClient,
  text: string,
  limit = 20,
): Promise<Customer[]> {
  let query = db
    .from('profiles')
    .select('*')
    .eq('role', 'customer')
    .order('full_name')
    .limit(limit);
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    const w = word.replace(/[%_,()]/g, '');
    if (w) query = query.or(`full_name.ilike.%${w}%,email.ilike.%${w}%,phone.ilike.%${w}%`);
  }
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

export const newCustomerSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter an email address'),
  full_name: z.string().trim().min(1, 'Enter a name').max(120),
  phone: z.string().trim().max(30).optional(),
});
export type NewCustomer = z.input<typeof newCustomerSchema>;

const createCustomerResponse = z.object({
  profile: z
    .object({ id: z.uuid(), full_name: z.string().nullable(), email: z.string().nullable() })
    .passthrough(),
  created: z.boolean(),
});

/** Staff add a customer (or find the one with that email). Runs the create-customer edge function. */
export async function createCustomer(db: StorageClient, input: NewCustomer) {
  const body = newCustomerSchema.parse(input);
  return createCustomerResponse.parse(await invoke(db, 'create-customer', body));
}

export const PHOTO_BUCKET = 'item-photos';
export const photoPath = (itemId: string, photoId: string) => `${itemId}/${photoId}.jpg`;

/** Staff add a photo for the shop. It is published while the thing is for sale. */
export async function addShopPhoto(
  db: StorageClient,
  photo: { itemId: string; photoId: string; jpeg: Blob },
) {
  const path = photoPath(photo.itemId, photo.photoId);
  const upload = await db.storage
    .from(PHOTO_BUCKET)
    .upload(path, photo.jpeg, { contentType: 'image/jpeg', upsert: false });
  if (upload.error) throw upload.error;
  const { error } = await db
    .from('item_photos')
    .insert({ id: photo.photoId, item_id: photo.itemId, storage_path: path, kind: 'listing' });
  if (error) throw error;
}

/** Reads a photo the phone saved, for upload. */
export type ReadPhoto = (uri: string) => Promise<ArrayBuffer>;

/**
 * Send one queued operation. Every operation is safe to send twice:
 * intake uses the phone's item id, photos use the phone's photo id, and a bin already
 * on the shelf is left alone.
 */
export async function sendQueueOp(
  db: StorageClient,
  op: QueueOp,
  readPhoto: ReadPhoto,
): Promise<SendResult> {
  try {
    switch (op.kind) {
      case 'intake': {
        const { error, status } = await db.rpc('intake_item', {
          p_item_id: op.itemId,
          p_container_code: op.containerCode,
          p_owner_id: op.ownerId,
          p_size: op.size,
          p_title: op.title ?? undefined,
          p_item_label_code: op.itemLabelCode ?? undefined,
        });
        if (error) return classify(status, error.message, error.code);
        const make = await sendMake(op, (make) =>
          db.rpc('set_intake_make', { p_item_id: op.itemId, ...make }),
        );
        return make.ok ? sendFromPhoto(db, op) : make;
      }
      case 'move_bin': {
        const { error, status } = await db.rpc('move_bin_to_shelf', {
          p_bin_code: op.binCode,
          p_shelf_code: op.shelfCode,
        });
        return error ? classify(status, error.message, error.code) : { ok: true };
      }
      case 'receive': {
        const { error, status } = await db.rpc('receive_item', {
          p_container_code: op.containerCode,
          p_item_code: op.itemCode,
        });
        if (error) return classify(status, error.message, error.code);
        return { ok: true };
      }
      case 'door_scan': {
        const { error, status } = await db.rpc('door_scan', {
          p_pickup_id: op.pickupId,
          p_item_id: op.itemId,
          p_label_code: op.labelCode,
          p_title: op.title,
          p_size: op.size,
        });
        if (error) return classify(status, error.message, error.code);
        const make = await sendMake(op, (make) =>
          db.rpc('set_pickup_thing_make', {
            p_pickup_id: op.pickupId,
            p_item_id: op.itemId,
            ...make,
          }),
        );
        return make.ok ? sendFromPhoto(db, op) : make;
      }
      case 'load_bin': {
        const { error, status } = await db.rpc('load_bin', {
          p_load_id: op.loadId,
          p_pickup_id: op.pickupId,
          p_bin_code: op.binCode,
          p_things: op.things.map(({ sorted, ...thing }) => ({ ...thing, ...sorted })),
        });
        return error ? classify(status, error.message, error.code) : { ok: true };
      }
      case 'receive_bin': {
        const { error, status } = await db.rpc('receive_bin', {
          p_bin_code: op.binCode,
          p_shelf_code: op.shelfCode,
        });
        return error ? classify(status, error.message, error.code) : { ok: true };
      }
      case 'sign_off': {
        const { error, status } = await db.rpc('sign_off_pickup', {
          p_pickup_id: op.pickupId,
          p_name: op.name,
          p_count: op.count,
        });
        if (error) return classify(status, error.message, error.code);
        return { ok: true };
      }
      case 'photo': {
        const path = photoPath(op.itemId, op.photoId);
        const bytes = await readPhoto(op.uri);
        const upload = await db.storage
          .from(PHOTO_BUCKET)
          .upload(path, bytes, { contentType: 'image/jpeg', upsert: false });
        if (upload.error && !isAlreadyThere(upload.error)) {
          const status = (upload.error as { status?: number }).status ?? 0;
          return classify(status, upload.error.message);
        }
        const { error, status } = await db.from('item_photos').insert({
          id: op.photoId,
          item_id: op.itemId,
          storage_path: path,
          kind: op.photoKind ?? 'intake',
        });
        if (error && error.code !== '23505') return classify(status, error.message, error.code);
        return { ok: true };
      }
    }
  } catch (e) {
    return { ok: false, retry: true, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * The brand and model, sent after the scan they belong to. The scan counts either way: only a lost
 * signal is worth another try.
 */
async function sendMake(
  op: { brand?: string; model?: string },
  send: (make: { p_brand: string; p_model: string }) => PromiseLike<{
    error: { message: string; code: string } | null;
    status: number;
  }>,
): Promise<SendResult> {
  if (!op.brand && !op.model) return { ok: true };
  const { error, status } = await send({
    // Null leaves what is there; the generated types cannot say so.
    p_brand: (op.brand ?? null) as string,
    p_model: (op.model ?? null) as string,
  });
  const sent: SendResult = error ? classify(status, error.message, error.code) : { ok: true };
  return !sent.ok && sent.retry ? sent : { ok: true };
}

/**
 * What it is worth and where it belongs, sent last: a change of name or brand asks for both again.
 * Only a lost signal is worth another try.
 */
async function sendFromPhoto(
  db: StorageClient,
  op: { itemId: string; estimate?: number; replacement?: number; sorted?: Sorted },
): Promise<SendResult> {
  const sent: SendResult[] = [];
  if (op.estimate !== undefined) {
    const { error, status } = await db.rpc('set_thing_estimate', {
      p_item_id: op.itemId,
      p_cents: op.estimate,
    });
    if (error) sent.push(classify(status, error.message, error.code));
  }
  if (op.replacement !== undefined) {
    const { error, status } = await db.rpc('set_thing_replacement', {
      p_item_id: op.itemId,
      p_cents: op.replacement,
    });
    if (error) sent.push(classify(status, error.message, error.code));
  }
  if (op.sorted) {
    const { error, status } = await db.rpc('set_thing_sorted', {
      p_item_id: op.itemId,
      p_category: op.sorted.category,
      // Null is allowed; the generated types cannot say so.
      p_kind: op.sorted.kind as string,
    });
    if (error) sent.push(classify(status, error.message, error.code));
  }
  return sent.find((s) => !s.ok && s.retry) ?? { ok: true };
}

function isAlreadyThere(error: { message: string }) {
  const e = error as { status?: number; statusCode?: string; message: string };
  return e.status === 409 || e.statusCode === '409' || /already exists/i.test(e.message);
}

/**
 * Should the phone try again later, or has the server refused for good?
 * Postgres codes say most: connection, resource and rollback errors (08, 40, 53, 57, 58)
 * and an expired sign-in are worth retrying; any other SQL error is a refusal a person must see.
 * With no code, the request never got an answer: retry.
 */
export function classify(status: number, message: string, code?: string | null): SendResult {
  let retry: boolean;
  if (code && /^(PGRST3|PT401)/.test(code))
    retry = true; // sign-in expired, or the second step is not done: it goes through after that
  else if (code && /^PGRST/.test(code)) retry = status >= 500;
  else if (code && /^[0-9A-Z]{5}$/.test(code)) retry = /^(08|40|53|57|58)/.test(code);
  else retry = status === 0 || status === 401 || status === 408 || status === 429 || status >= 500;
  return { ok: false, retry, error: message };
}
