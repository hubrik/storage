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

/** Staff check a thing its owner is selling, and put it in the shop. It needs a photo. */
export async function putInShop(itemId: string, details: ListingDetails) {
  const status = localStack();
  const svc = createStorageClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false },
  });
  const path = `${itemId}/${randomUUID()}.jpg`;
  const up = await svc.storage
    .from('item-photos')
    .upload(path, new TextEncoder().encode('jpeg'), { contentType: 'image/jpeg' });
  if (up.error) throw up.error;
  const row = await svc
    .from('item_photos')
    .insert({ item_id: itemId, storage_path: path, kind: 'intake' });
  if (row.error) throw row.error;
  const staff = await as('staff@storage.test');
  await saveListingDetails(staff, itemId, details);
  await listItem(staff, itemId);
}
