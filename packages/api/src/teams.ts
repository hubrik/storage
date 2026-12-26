// Teams: people a customer lets see or manage their things, and the teams a customer is on.
import { z } from 'zod';
import { emailSchema } from './auth';
import type { StorageClient } from './client';
import type { Enums } from './database.types';
import { placeName } from './my-stuff';
import { ActionError } from './pickups';

function fail(error: { message: string; code?: string; hint?: string | null }): never {
  throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

export type TeamRole = Enums<'team_role'>;
const roleSchema = z.enum(['view', 'manage']);

/** A bin, spot or shelf that holds the customer's things. */
const spaceSchema = z.object({
  id: z.uuid(),
  kind: z.string(),
  name: z.string(),
  things: z.number().int(),
});
export type Space = z.infer<typeof spaceSchema>;

/** "Bin B-21". Places of their own are often named "Bin 3" already. */
export const spaceName = (space: Space): string =>
  /^(bin|shelf)\b/i.test(space.name) ? space.name : (placeName({ location: space }) ?? space.name);

export async function listMySpaces(db: StorageClient): Promise<Space[]> {
  const { data, error } = await db.rpc('my_spaces');
  if (error) fail(error);
  return z.array(spaceSchema).parse(data);
}

const teamMemberSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  /** Known once they joined. */
  name: z.string().nullable(),
  role: roleSchema,
  everything: z.boolean(),
  /** Where they may look, when that is not everything. */
  space_ids: z.array(z.uuid()),
  joined: z.boolean(),
});
export type TeamMember = z.infer<typeof teamMemberSchema>;

export async function listMyTeam(db: StorageClient): Promise<TeamMember[]> {
  const { data, error } = await db.rpc('my_team');
  if (error) fail(error);
  return z.array(teamMemberSchema).parse(data);
}

/** "Can manage everything", "Can see Bin B-14 and Bin B-21" */
export function accessLine(m: TeamMember, spaces: Space[]): string {
  const can = m.role === 'manage' ? 'Can manage' : 'Can see';
  if (m.everything) return `${can} everything`;
  const names = spaces.filter((s) => m.space_ids.includes(s.id)).map(spaceName);
  if (names.length === 0) return `${can} places that are empty now`;
  return `${can} ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`}`;
}

/** What someone on a team may do, and where. No spaces: everything, also what is stored later. */
export type TeamAccess = { role: TeamRole; spaceIds: string[] | null };

export async function inviteToTeam(db: StorageClient, email: string, access: TeamAccess) {
  const { error } = await db.rpc('invite_to_team', {
    p_email: emailSchema.parse(email),
    p_role: access.role,
    p_space_ids: access.spaceIds ?? undefined,
  });
  if (error) fail(error);
}

export async function changeTeamMember(db: StorageClient, id: string, access: TeamAccess) {
  const { error } = await db.rpc('change_team_member', {
    p_id: id,
    p_role: access.role,
    p_space_ids: access.spaceIds ?? undefined,
  });
  if (error) fail(error);
}

/** The owner takes someone off, or someone leaves. */
export async function removeTeamMember(db: StorageClient, id: string) {
  const { error } = await db.rpc('remove_team_member', { p_id: id });
  if (error) fail(error);
}

const teamChangeSchema = z.object({
  id: z.uuid(),
  at: z.string(),
  who: z.string(),
  /** The status it got, or 'pickup' for a booked pickup: then `thing` is its day. */
  what: z.string(),
  thing: z.string(),
});
export type TeamChange = z.infer<typeof teamChangeSchema>;

/** "Sam put Skis up for sale" */
export function changeLine({ who, what, thing }: TeamChange): string {
  switch (what) {
    case 'for_sale':
      return `${who} put ${thing} up for sale`;
    case 'stored':
      return `${who} kept ${thing} in storage`;
    case 'return_requested':
      return `${who} is bringing ${thing} home`;
    case 'pickup':
      return `${who} booked a pickup for ${thing}`;
    default:
      return `${who} changed ${thing}`;
  }
}

/** What others did with the customer's things, newest first. */
export async function listTeamChanges(db: StorageClient): Promise<TeamChange[]> {
  const { data, error } = await db.rpc('team_changes');
  if (error) fail(error);
  return z.array(teamChangeSchema).parse(data);
}

const teamSchema = z.object({
  id: z.uuid(),
  owner_id: z.uuid(),
  owner_name: z.string(),
  role: roleSchema,
  everything: z.boolean(),
  /** False: an invitation still to answer. */
  joined: z.boolean(),
});
export type Team = z.infer<typeof teamSchema>;

/** The teams of others the signed-in customer is on, and invitations to one. */
export async function listTeamsIAmOn(db: StorageClient): Promise<Team[]> {
  const { data, error } = await db.rpc('teams_i_am_on');
  if (error) fail(error);
  return z.array(teamSchema).parse(data);
}

export async function answerTeamInvitation(db: StorageClient, id: string, accept: boolean) {
  const { error } = await db.rpc('answer_team_invitation', { p_id: id, p_accept: accept });
  if (error) fail(error);
}

const customerTeamSchema = teamMemberSchema
  .omit({ everything: true, space_ids: true })
  .extend({ spaces: z.array(z.string()).nullable() });

/** Staff: who else may speak for this customer. */
export async function listCustomerTeam(db: StorageClient, customerId: string) {
  const { data, error } = await db.rpc('customer_team', { p_customer_id: customerId });
  if (error) fail(error);
  return z.array(customerTeamSchema).parse(data);
}
