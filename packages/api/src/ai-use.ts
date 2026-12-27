import { z } from 'zod';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

const totalsSchema = z.object({
  kinds: z.array(
    z.object({
      kind: z.enum(['suggestion', 'photo_list', 'photo_of_one', 'price', 'sorting']),
      uses: z.number().int(),
      cost: z.number().int(),
    }),
  ),
  owners: z.array(
    z.object({
      /** Null when the things belong to several people, or to nobody known yet. */
      owner_id: z.uuid().nullable(),
      name: z.string().nullable(),
      /** What they and their team asked for, without our staff and the scheduled jobs. */
      asked: z.number().int(),
      asked_cost: z.number().int(),
      uses: z.number().int(),
      cost: z.number().int(),
    }),
  ),
  /** Uses of a model we have no price for: they are missing from the costs. */
  unpriced: z.number().int(),
});
export type AiUseTotals = z.infer<typeof totalsSchema>;

/** Admins: what the AI was used for in one month ("2026-12-01"). Costs are in millionths of a US dollar. */
export async function getAiUseTotals(db: StorageClient, month: string): Promise<AiUseTotals> {
  const { data, error } = await db.rpc('ai_use_totals', { p_month: month });
  if (error) throw new ActionError(error.message, error.code);
  return totalsSchema.parse(data);
}
