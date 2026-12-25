// Which sites the team works at, and the log of who opened whose details.
import { z } from 'zod';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

function fail(error: { message: string; code?: string; hint?: string | null }): never {
  throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

/** Sites by person. Admins get everyone's; others get their own. Admins themselves need none. */
export async function listTeamSites(db: StorageClient): Promise<Map<string, string[]>> {
  const { data, error } = await db.from('site_members').select('profile_id, site_id');
  if (error) fail(error);
  const sites = new Map<string, string[]>();
  for (const m of data) sites.set(m.profile_id, [...(sites.get(m.profile_id) ?? []), m.site_id]);
  return sites;
}

/** Admins: they see and work at exactly these sites from now on. */
export async function setStaffSites(
  db: StorageClient,
  profileId: string,
  siteIds: string[],
): Promise<void> {
  const { error } = await db.rpc('set_staff_sites', {
    p_profile_id: profileId,
    p_site_ids: siteIds,
  });
  if (error) fail(error);
}

/** Admins: the ids of team members who have an authenticator app. */
export async function listSecondSteps(db: StorageClient): Promise<Set<string>> {
  const { data, error } = await db.rpc('team_second_steps');
  if (error) fail(error);
  return new Set(data.filter((p) => p.has_one).map((p) => p.profile_id));
}

/** Admins: for someone who lost their phone. Signs them out everywhere. */
export async function resetSecondStep(db: StorageClient, profileId: string): Promise<void> {
  const { error } = await db.rpc('reset_second_step', { p_profile_id: profileId });
  if (error) fail(error);
}

/** Call before showing a customer's details. */
export async function logCustomerOpened(db: StorageClient, customerId: string): Promise<void> {
  const { error } = await db.rpc('log_customer_opened', { p_customer_id: customerId });
  if (error) fail(error);
}

const person = z
  .object({ full_name: z.string().nullable(), email: z.string().nullable() })
  .transform((p) => p.full_name ?? p.email ?? 'Deleted account');
const accessSchema = z.object({
  id: z.number(),
  action: z.enum(['customer_opened', 'customer_found', 'sites_changed', 'second_step_reset']),
  note: z.string().nullable(),
  created_at: z.string(),
  subject_id: z.uuid(),
  actor: person,
  subject: person,
});
export type AccessEntry = z.infer<typeof accessSchema>;

export const ACCESS_LOG_SHOWN = 200;

/** Admins: the newest entries first, about everyone or about one person. */
export async function listAccessLog(db: StorageClient, subjectId?: string): Promise<AccessEntry[]> {
  let query = db
    .from('access_log')
    .select(
      'id, action, note, created_at, subject_id, actor:profiles!access_log_actor_id_fkey(full_name, email), subject:profiles!access_log_subject_id_fkey(full_name, email)',
    )
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(ACCESS_LOG_SHOWN);
  if (subjectId) query = query.eq('subject_id', subjectId);
  const { data, error } = await query;
  if (error) fail(error);
  return z.array(accessSchema).parse(data);
}
