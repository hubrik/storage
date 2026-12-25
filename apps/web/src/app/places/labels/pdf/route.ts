import { listLabels } from '@storage/api';
import { z } from 'zod';
import { currentUser } from '@/lib/auth';
import { env } from '@/lib/env';
import { renderLabelsPdf } from '@/lib/labels/pdf';

const querySchema = z.object({
  batch: z.uuid(),
  layout: z.enum(['thermal', 'sheet']).default('sheet'),
});

/** Labels a customer made for their own places. The database gives them only their own. */
export async function GET(request: Request) {
  const user = await currentUser();
  if (user?.role !== 'customer') return new Response('Not allowed', { status: 403 });
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return new Response('Choose which labels to print', { status: 400 });
  const { batch, layout } = parsed.data;
  const labels = await listLabels(user.supabase, { batchId: batch });
  if (labels.length === 0) return new Response('No labels found', { status: 404 });
  const pdf = await renderLabelsPdf(
    labels.map((l) => ({ code: l.code })),
    layout,
    env.NEXT_PUBLIC_SITE_URL,
  );
  return new Response(Buffer.from(pdf), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename="labels-${layout}.pdf"`,
      'cache-control': 'private, no-store',
    },
  });
}
