// Teams: people a customer lets see or manage their things, and the teams a customer is on.
import { firstName } from '@storage/core';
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
  /^(bin|shelf|locker)\b/i.test(space.name)
    ? space.name
    : (placeName({ location: space }) ?? space.name);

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

/** "Can manage everything", "Can see Bin B-14 and Bin B-21", "Can see what the team shares" */
export function accessLine(m: TeamMember, spaces: Space[]): string {
  const can = m.role === 'manage' ? 'Can manage' : 'Can see';
  if (m.everything) return `${can} everything`;
  const names = spaces.filter((s) => m.space_ids.includes(s.id)).map(spaceName);
  if (names.length === 0) return `${can} what the team shares`;
  return `${can} ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`}`;
}

/**
 * What someone on a team may do, and where. Null: everything, also what is stored later. Shared spaces
 * are for the whole team, so an empty list is those only.
 */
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
  /** What its owner calls it. */
  team_name: z.string().nullable(),
  /** Whether anything belongs to the team. */
  shared: z.boolean(),
  /** Whether they may also see things that are the owner's own. */
  own: z.boolean(),
});
export type Team = z.infer<typeof teamSchema>;

/** The teams of others the signed-in customer is on, and invitations to one. */
export async function listTeamsIAmOn(db: StorageClient): Promise<Team[]> {
  const { data, error } = await db.rpc('teams_i_am_on');
  if (error) fail(error);
  return z.array(teamSchema).parse(data);
}

/** Of the teams they are on: those whose holder sees everything of theirs too, by the id of the team. */
export async function listTeamsIShareWith(db: StorageClient): Promise<string[]> {
  const { data, error } = await db.rpc('teams_i_share_with');
  if (error) fail(error);
  return z.array(z.uuid()).parse(data);
}

/** Lets whoever started a team see or manage everything of the signed-in customer's own. */
export async function shareBack(db: StorageClient, teamId: string, role: TeamRole) {
  const { error } = await db.rpc('share_back', { p_team_id: teamId, p_role: role });
  if (error) fail(error);
}

/** What sharing one's own things with whoever started a team says. */
export function shareBackWords({ owner_name }: Pick<Team, 'owner_name'>) {
  const who = firstName(owner_name);
  return {
    start: `Share my things with ${who}`,
    question: `Share your own things with ${who}?`,
    detail: `${who} then sees all your things and places, and your pickups with their address. Your bills, card and payouts stay private. Others on the team see none of it.`,
    look: `${who} can only look`,
    manage: `${who} can manage them too`,
    done: `${who} can see your things now. Change or stop it under the people on your team.`,
    shared: `You share your own things with ${who}.`,
    leaving: `${who} still sees your own things until you take them off your team.`,
  };
}

/** "You can manage what the team shares" */
export const otherTeamLine = (t: Pick<Team, 'role' | 'everything' | 'shared' | 'own'>): string =>
  `You can ${t.role === 'manage' ? 'manage' : 'see'} ${
    t.everything
      ? 'everything they have'
      : !t.own
        ? 'what the team shares'
        : t.shared
          ? 'what the team shares, and some of their own things'
          : 'some of their things'
  }`;

const myTeamSpaceSchema = z.object({
  name: z.string().nullable(),
  /** Whether anything of theirs belongs to the team. */
  shared: z.boolean(),
  /** Whether anything does not. */
  own: z.boolean(),
});
export type MyTeamSpace = z.infer<typeof myTeamSpaceSchema>;

/** The signed-in customer's own team: its name, and whether it has anything. */
export async function getMyTeamSpace(db: StorageClient): Promise<MyTeamSpace> {
  const { data, error } = await db.rpc('my_team_space').maybeSingle();
  if (error) fail(error);
  return data ? myTeamSpaceSchema.parse(data) : { name: null, shared: false, own: false };
}

export const teamNameSchema = z.string().trim().max(40, 'Use a shorter name.');

/** Such as a family name. Empty takes it away. */
export async function nameTeam(db: StorageClient, name: string) {
  const { error } = await db.rpc('name_team', { p_name: teamNameSchema.parse(name) });
  if (error) fail(error);
}

/** "The Millers", or "Rik’s team" when it has no name. */
export const teamName = (team: Pick<Team, 'team_name' | 'owner_name'>): string =>
  team.team_name ?? `${firstName(team.owner_name)}’s team`;

/** What Places and Transfer show at one time: someone's own, or those of a team. My stuff has all of them. */
export type Inventory = {
  /** To choose it by. */
  key: string;
  /** Whose account holds it. */
  ownerId: string;
  /** That person's name. Null for the signed-in one. */
  name: string | null;
  /** The name of the team, when these are the team's. */
  team: string | null;
  /** Only what is shared, or only what is not. Left out: there is one kind. */
  shared?: boolean;
  canManage: boolean;
  /** Pickups are about the whole inventory, not about some places. */
  everything: boolean;
  /** To choose it from a list. */
  label: string;
};

/** Of what belongs to the team of this person. */
export const teamKey = (ownerId: string) => `team-${ownerId}`;

/** Never empty: their own is always there. */
export type Inventories = [Inventory, ...Inventory[]];

/** "Our stuff" when more than their own is on it. */
export const allStuffTitle = (all: Inventories): string =>
  all.length > 1 ? 'Our stuff' : 'My stuff';

/** The accounts on which they may change things, each by one of its inventories. Their own comes first. */
export const managedAccounts = (all: Inventories): Inventory[] =>
  all.filter((i, at) => i.canManage && all.findIndex((x) => x.ownerId === i.ownerId) === at);

/** What the signed-in customer can choose from. Their own comes first. */
export function inventories(userId: string, teams: Team[], mine: MyTeamSpace): Inventories {
  const own = { ownerId: userId, name: null, canManage: true, everything: true };
  return [
    { ...own, key: userId, team: null, shared: mine.shared ? false : undefined, label: 'Mine' },
    ...(mine.shared ? [ofTeam(own, mine.name ?? 'My team')] : []),
    ...teams
      .filter((t) => t.joined)
      .flatMap((t) => {
        const theirs = {
          ownerId: t.owner_id,
          name: t.owner_name,
          canManage: t.role === 'manage',
          everything: t.everything,
        };
        const shared = t.shared ? false : undefined;
        return [
          ...(t.shared || !t.own ? [ofTeam(theirs, teamName(t))] : []),
          ...(t.own
            ? [{ ...theirs, key: t.owner_id, team: null, shared, label: t.owner_name }]
            : []),
        ];
      }),
  ];
}

const ofTeam = (
  holder: Pick<Inventory, 'ownerId' | 'name' | 'canManage' | 'everything'>,
  team: string,
): Inventory => ({ ...holder, key: teamKey(holder.ownerId), team, shared: true, label: team });

/**
 * The one with this key. Without a choice, or with one that is gone: their own, or a team's when they
 * have nothing of their own.
 */
export function pickInventory(
  list: Inventories,
  key: string | undefined,
  mine: MyTeamSpace,
): Inventory {
  const wanted = key?.replace(/^team-/, '');
  const chosen =
    list.find((i) => i.key === key) ?? list.find((i) => i.name !== null && i.ownerId === wanted);
  return chosen ?? (mine.own ? undefined : list.find((i) => i.team !== null)) ?? list[0];
}

/** The inventory a thing or place is in. Undefined when they are on no team that has it. */
export const inventoryOf = (
  list: Inventory[],
  ownerId: string,
  shared: boolean,
): Inventory | undefined =>
  list.find((i) => i.ownerId === ownerId && (i.team !== null) === shared) ??
  // Their first shared thing can be ahead of the list. The other way round it is not the team's.
  (shared ? list.find((i) => i.ownerId === ownerId) : undefined);

/** "My stuff", "Our stuff" for a team's, "Rik’s stuff" */
export const whoseTitle = (i: Pick<Inventory, 'name' | 'team'>, what: string): string =>
  `${i.team !== null ? 'Our' : i.name === null ? 'My' : `${firstName(i.name)}’s`} ${what}`;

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
