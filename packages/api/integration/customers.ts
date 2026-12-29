import { randomUUID } from 'node:crypto';
import {
  acceptAgreement,
  acceptAppTerms,
  bookPickup,
  cancelPickup,
  createCustomer,
  getListingDraft,
  getLegalDocument,
  getPickupDates,
  listItem,
  saveListingDetails,
  type StorageClient,
} from '../src';
import { serviceClient, signedIn } from './setup';

/** Staff check a thing its owner is selling, and put it in the shop. It needs a shop photo. */
export async function putInShop(itemId: string) {
  const staff = await signedIn('staff@storage.test');
  const draft = (await getListingDraft(staff, itemId))!;
  await saveListingDetails(staff, itemId, {
    title: draft.title ?? '',
    description: draft.description ?? '',
    category: 'outdoors',
    kind: null,
    brand: 'Acme',
    model: '',
    condition: 'good',
    color: 'Black',
    condition_note: 'Scuffed at one end.',
    width_cm: 60,
    depth_cm: null,
    height_cm: 200.5,
  });
  await listItem(staff, itemId);
}

const SITE_ID = '10000000-0000-4000-a000-000000000002';

/** A new customer, signed in, who is 19 or older and said yes to AI. */
export async function newCustomer(name: string) {
  const staff = await signedIn('staff@storage.test');
  const email = `${name.toLowerCase()}-${Date.now()}@storage.test`;
  const { profile } = await createCustomer(staff, { email, full_name: name });
  await serviceClient().auth.admin.updateUserById(profile.id, { password: 'password123' });
  await serviceClient()
    .from('profiles')
    .update({
      adult_at: new Date().toISOString(),
      ai_allowed: true,
      ai_auto: true,
      ai_team: true,
    })
    .eq('id', profile.id);
  return { id: profile.id, email, db: await signedIn(email) };
}

/**
 * A thing on a customer's list that is not in storage: they book a pickup for it, then cancel.
 * They must have accepted the agreement (see `accept`).
 */
export async function listedThing(db: StorageClient, title: string) {
  const id = randomUUID();
  const pickupId = randomUUID();
  const [date] = await getPickupDates(db, SITE_ID);
  await bookPickup(db, {
    pickupId,
    siteId: SITE_ID,
    date: date!,
    address: '5 Hall St, Nelson',
    things: [{ id, title, size: 'medium' }],
  });
  await cancelPickup(db, pickupId);
  return id;
}

export async function accept(db: StorageClient) {
  await acceptAgreement(db, (await getLegalDocument(db, 'agreement')).version);
}

/** They read the app and plan terms, which comes before buying the plan. */
export async function acceptTerms(db: StorageClient) {
  await acceptAppTerms(db, (await getLegalDocument(db, 'app_terms')).version, true);
}

/** Puts a photo on a thing. Returns where it is stored. */
export async function addPhoto(
  itemId: string,
  kind: 'intake' | 'door_verification',
  bytes: string,
) {
  const svc = serviceClient();
  const path = `${itemId}/${randomUUID()}.jpg`;
  const up = await svc.storage
    .from('item-photos')
    .upload(path, new TextEncoder().encode(bytes), { contentType: 'image/jpeg' });
  if (up.error) throw up.error;
  const row = await svc.from('item_photos').insert({ item_id: itemId, storage_path: path, kind });
  if (row.error) throw row.error;
  return path;
}
