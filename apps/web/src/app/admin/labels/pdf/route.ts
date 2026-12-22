import { listLabels } from '@storage/api';
import { isStaffRole } from '@storage/core';
import { z } from 'zod';
import { currentUser } from '@/lib/auth';
import { env } from '@/lib/env';
import { renderLabelsPdf } from '@/lib/labels/pdf';

const querySchema = z.object({
  batch: z.string().uuid().optional(),
  codes: z
    .string()
    .transform((s) =>
      s
        .split(',')
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean),
    )
    .pipe(z.array(z.string().regex(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/)).max(500))
    .optional(),
  layout: z.enum(['thermal', 'sheet']).default('thermal'),
});

export async function GET(request: Request) {
  const user = await currentUser();
  if (!user || !isStaffRole(user.role)) return new Response('Not allowed', { status: 403 });
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success || (!parsed.data.batch && !parsed.data.codes)) {
    return new Response('Give a batch or a list of codes', { status: 400 });
  }
  const { batch, codes, layout } = parsed.data;
  const labels = await listLabels(user.supabase, { batchId: batch, codes });
  if (labels.length === 0) return new Response('No labels found', { status: 404 });

  // Bound location labels show the location name under the code.
  const locIds = labels
    .filter((l) => l.target_type && l.target_type !== 'item' && l.target_id)
    .map((l) => l.target_id!);
  const { data: locs } = locIds.length
    ? await user.supabase.from('locations').select('id, name').in('id', locIds)
    : { data: [] };
  const names = new Map((locs ?? []).map((l) => [l.id, l.name]));

  const pdf = await renderLabelsPdf(
    labels.map((l) => ({ code: l.code, caption: l.target_id ? names.get(l.target_id) : null })),
    layout,
    env.NEXT_PUBLIC_SITE_URL,
  );
  return new Response(Buffer.from(pdf), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename="storage-labels-${layout}.pdf"`,
      'cache-control': 'private, no-store',
    },
  });
}
