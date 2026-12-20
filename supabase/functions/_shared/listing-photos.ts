// Keeps the public listing-photos bucket to exactly the photos of things for sale.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

type Work = { photo_id: string; storage_path: string; action: 'publish' | 'unpublish' };

export async function syncListingPhotos(db: SupabaseClient) {
  const work = await db.rpc('listing_photo_work', { p_limit: 100 });
  if (work.error) throw new Error(work.error.message);
  const result = { published: 0, removed: 0, failed: 0 };
  for (const w of work.data as Work[]) {
    try {
      if (w.action === 'publish') {
        const file = await db.storage.from('item-photos').download(w.storage_path);
        if (file.error) throw file.error;
        const up = await db.storage.from('listing-photos').upload(w.storage_path, file.data, {
          upsert: true,
          contentType: file.data.type || 'image/jpeg',
        });
        if (up.error) throw up.error;
        result.published++;
      } else {
        const gone = await db.storage.from('listing-photos').remove([w.storage_path]);
        if (gone.error) throw gone.error;
        result.removed++;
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
