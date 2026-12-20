// Keeps the public listing-photos bucket to exactly the photos of things for sale: copies new
// ones from the private bucket and removes those of things sold or withdrawn. Run every minute by
// a scheduled job and after each sale; only callers holding the service key may run it.
import { adminClient, hasServiceKey } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';

type Work = { photo_id: string; storage_path: string; action: 'publish' | 'unpublish' };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);
  if (!hasServiceKey(req)) return errorResponse('Not allowed', 403);
  const db = adminClient();

  const work = await db.rpc('listing_photo_work', { p_limit: 100 });
  if (work.error) return errorResponse(work.error.message, 500);
  let published = 0;
  let removed = 0;
  let failed = 0;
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
        published++;
      } else {
        const gone = await db.storage.from('listing-photos').remove([w.storage_path]);
        if (gone.error) throw gone.error;
        removed++;
      }
      const marked = await db.rpc('mark_listing_photo', {
        p_photo_id: w.photo_id,
        p_published: w.action === 'publish',
      });
      if (marked.error) throw marked.error;
    } catch (e) {
      failed++;
      console.error('publish-listing-photos', w.storage_path, e);
    }
  }
  return json({ published, removed, failed });
});
