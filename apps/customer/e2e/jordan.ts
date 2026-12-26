import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  createStorageClient,
  listItem,
  saveListingDetails,
  type ListingDetails,
} from '@storage/api';

function localStack() {
  return JSON.parse(
    execSync('pnpm exec supabase status -o json', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }),
  ) as { API_URL: string; PUBLISHABLE_KEY: string; SECRET_KEY: string };
}

async function as(email: string) {
  const status = localStack();
  const db = createStorageClient(status.API_URL, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false },
  });
  const { error } = await db.auth.signInWithPassword({
    email,
    password: 'password123',
  });
  if (error) throw error;
  return db;
}

/** The other seeded customer, signed in outside the browser. */
export const asJordan = () => as('jordan@storage.test');

/** The customer the browser is signed in as. */
export const asMaya = () => as('maya@storage.test');

/** A real, tiny photo: one that cannot be read is taken off the page as soon as it fails to load. */
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDACgcHiMeGSgjISMtKygwPGRBPDc3PHtYXUlkkYCZlo+AjIqgtObDoKrarYqMyP/L2u71////m8H////6/+b9//j/wAALCAAIAAgBAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/AJq//9k=',
  'base64',
);

/** Two photos of a thing: at the door, then at intake. Gives back a way to remove them. */
export async function withPhotos(title: string) {
  const status = localStack();
  const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const item = await svc.from('items').select('id').eq('title', title).single();
  if (item.error) throw item.error;
  const ids: string[] = [];
  for (const kind of ['door_verification', 'intake'] as const) {
    const id = randomUUID();
    const path = `${item.data.id}/${id}.jpg`;
    const up = await svc.storage
      .from('item-photos')
      .upload(path, JPEG, { contentType: 'image/jpeg' });
    if (up.error) throw up.error;
    const row = await svc
      .from('item_photos')
      .insert({ id, item_id: item.data.id, storage_path: path, kind });
    if (row.error) throw row.error;
    ids.push(id);
  }
  return {
    main: async () =>
      (await svc.from('item_photos').select('kind').in('id', ids).eq('is_main', true)).data,
    remove: async () => {
      await svc.storage.from('item-photos').remove(ids.map((id) => `${item.data.id}/${id}.jpg`));
      await svc.from('item_photos').delete().in('id', ids);
    },
  };
}

/** Staff check a thing its owner is selling, and put it in the shop. It needs a photo. */
export async function putInShop(itemId: string, details: ListingDetails) {
  const status = localStack();
  const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const path = `${itemId}/${randomUUID()}.jpg`;
  const up = await svc.storage
    .from('item-photos')
    .upload(path, JPEG, { contentType: 'image/jpeg' });
  if (up.error) throw up.error;
  const row = await svc
    .from('item_photos')
    .insert({ item_id: itemId, storage_path: path, kind: 'intake' });
  if (row.error) throw row.error;
  const staff = await as('staff@storage.test');
  await saveListingDetails(staff, itemId, details);
  await listItem(staff, itemId);
}
