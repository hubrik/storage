// Where eBay sends people back to after they connected their account, or said no. Those who began in the
// iPhone app go on to the app, which finishes it: whoever finishes must be the one who began.
import { finishOwnEbay } from '@storage/api';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireCustomer } from '@/lib/auth';
import { EBAY_BACK } from '@/lib/ebay-back';

const cameSchema = z.object({
  code: z.string().min(1).max(4000),
  state: z.string().min(1).max(200),
});

export async function GET(req: Request) {
  const { searchParams, search } = new URL(req.url);
  const came = cameSchema.safeParse(Object.fromEntries(searchParams));
  if (searchParams.get('state')?.startsWith('app.'))
    return new Response(null, {
      status: 303,
      headers: { location: `storage-customer://ebay${search}`, 'cache-control': 'no-store' },
    });

  const { supabase } = await requireCustomer(`/ebay${search}`);
  const jar = await cookies();
  const thing = z.uuid().safeParse(jar.get(EBAY_BACK)?.value);
  let how = 'no';
  if (came.success) {
    try {
      await finishOwnEbay(supabase, came.data);
      how = 'connected';
    } catch (e) {
      console.error('ebay: could not connect', e instanceof Error ? e.message : e);
      how = 'failed';
    }
  }
  jar.delete({ name: EBAY_BACK, path: '/ebay' });
  redirect(thing.success ? `/stuff/${thing.data}?ebay=${how}#sell-myself` : '/stuff');
}
