// Keeps the public listing-photos bucket to exactly the photos of things for sale, each with a small
// copy for lists; and makes a private small copy of every photo, for its owner's own list.
import jpeg from 'npm:jpeg-js@0.4.4';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { shrink, smallPathOf } from './shrink.ts';

type Work = { photo_id: string; storage_path: string; action: 'publish' | 'shrink' | 'unpublish' };

/** Wide enough for two columns on a sharp phone screen, and four on a laptop. */
const SMALL_EDGE = 640;
/** The small copy, or null for a picture we cannot read or that is already small. */
function smallCopy(bytes: Uint8Array): Uint8Array | null {
  try {
    // Our apps upload at most 1600 px. Something far bigger would run out of memory.
    const full = jpeg.decode(bytes, {
      useTArray: true,
      maxResolutionInMP: 3,
      maxMemoryUsageInMB: 128,
    });
    if (Math.max(full.width, full.height) <= SMALL_EDGE) return null;
    return new Uint8Array(jpeg.encode(shrink(full, SMALL_EDGE), 72).data);
  } catch (e) {
    console.error('listing photos: cannot make smaller', String(e));
    return null;
  }
}

/**
 * `shrinkAtMost`: making a small copy takes over half a second of the two a function is allowed, so
 * only the photo job does it, a couple at a time. Until then lists show the full photo.
 */
export async function syncListingPhotos(db: SupabaseClient, shrinkAtMost = 0) {
  const work = await db.rpc('listing_photo_work', { p_limit: 100 });
  if (work.error) throw new Error(work.error.message);
  const result = { published: 0, shrunk: 0, removed: 0, failed: 0 };
  const shop = db.storage.from('listing-photos');
  for (const w of work.data as Work[]) {
    if (w.action === 'shrink' && result.shrunk >= shrinkAtMost) break;
    try {
      if (w.action === 'unpublish') {
        const gone = await shop.remove([w.storage_path, smallPathOf(w.storage_path)]);
        if (gone.error) throw gone.error;
        result.removed++;
      } else {
        const file = await db.storage.from('item-photos').download(w.storage_path);
        if (file.error) throw file.error;
        if (w.action === 'shrink') {
          const small = smallCopy(new Uint8Array(await file.data.arrayBuffer()));
          const path = small ? smallPathOf(w.storage_path) : w.storage_path;
          if (small) {
            const up = await shop.upload(path, small, { upsert: true, contentType: 'image/jpeg' });
            if (up.error) throw up.error;
          }
          const marked = await db.rpc('mark_small_photo', {
            p_photo_id: w.photo_id,
            p_small_path: path,
          });
          if (marked.error) throw marked.error;
          result.shrunk++;
          continue;
        }
        const up = await shop.upload(w.storage_path, file.data, {
          upsert: true,
          contentType: file.data.type || 'image/jpeg',
        });
        if (up.error) throw up.error;
        result.published++;
      }
      const marked = await db.rpc('mark_listing_photo', {
        p_photo_id: w.photo_id,
        p_published: w.action === 'publish',
      });
      if (marked.error) throw marked.error;
    } catch (e) {
      result.failed++;
      console.error('listing photos', w.storage_path, e);
    }
  }
  return result;
}

/** Small copies for owners, in the private bucket. The shop's go first: this gets what time is left. */
export async function makeThumbs(db: SupabaseClient, atMost: number) {
  const result = { made: 0, failed: 0 };
  if (atMost <= 0) return result;
  const work = await db.rpc('photo_thumb_work', { p_limit: 20 });
  if (work.error) throw new Error(work.error.message);
  const photos = db.storage.from('item-photos');
  for (const w of work.data as { photo_id: string; storage_path: string }[]) {
    if (result.made >= atMost) break;
    try {
      const file = await photos.download(w.storage_path);
      if (file.error) throw file.error;
      const small = smallCopy(new Uint8Array(await file.data.arrayBuffer()));
      const path = small ? smallPathOf(w.storage_path) : w.storage_path;
      if (small) {
        const up = await photos.upload(path, small, { upsert: true, contentType: 'image/jpeg' });
        if (up.error) throw up.error;
      }
      const marked = await db.rpc('mark_photo_thumb', {
        p_photo_id: w.photo_id,
        p_thumb_path: path,
      });
      if (marked.error) throw marked.error;
      result.made++;
    } catch (e) {
      result.failed++;
      console.error('small photos', w.storage_path, e);
    }
  }
  return result;
}
