import 'server-only';
import {
  accessLine,
  answerTeamInvitation,
  changeLine,
  changeTeamMember,
  confirmEmailCode,
  getMyTeamSpace,
  inviteToTeam,
  listExtraEmails,
  listMySpaces,
  listMyTeam,
  listOwnPlaces,
  listTeamChanges,
  listTeamsIAmOn,
  nameTeam,
  removeEmail,
  removeTeamMember,
  requestEmailCode,
  sendFeedback,
  shareBack,
  shareBackWords,
  spaceName,
  teamName,
  teamNameSchema,
  updateMyDetails,
} from '@storage/api';
import { sharedSpaces } from '@storage/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { addTool, page, type Asker } from './tool';

const ACCESS = {
  may: z.enum(['view', 'manage']).describe('view: only look. manage: also change, sell and book.'),
  only_place_ids: z
    .array(z.uuid())
    .optional()
    .describe(
      'Shared spaces are for everyone on the team. This is what they can see besides those: places of the person’s own, from places in get_team. Empty: only the shared spaces. Leave out for everything.',
    ),
};
type Access = { may: 'view' | 'manage'; only_place_ids?: string[] };
const access = (a: Access) => ({ role: a.may, spaceIds: a.only_place_ids ?? null });

/** "Can manage Bin B-14" */
async function accessWords(me: Asker, a: Access): Promise<string> {
  const spaces = await listMySpaces(me.db);
  const unknown = a.only_place_ids?.find((id) => !spaces.some((s) => s.id === id));
  if (unknown) throw new Error(`There is no place ${unknown}. See get_team.`);
  return accessLine(
    {
      id: '',
      email: '',
      name: null,
      joined: false,
      role: a.may,
      everything: !a.only_place_ids,
      space_ids: a.only_place_ids ?? [],
    },
    spaces,
  );
}

async function member(me: Asker, id: string) {
  const found = (await listMyTeam(me.db)).find((m) => m.id === id);
  if (!found) throw new Error('That person is not on their team. See get_team.');
  return found;
}

export function accountTools(server: McpServer, me: Asker) {
  addTool(server, me, 'get_account', {
    title: 'Look at the account',
    description:
      'The person’s name, phone and emails, the teams of others they are on, and the pages for what only they can do themselves.',
    kind: 'look',
    input: {},
    run: async () => {
      const [{ data: profile, error }, extras, teams] = await Promise.all([
        me.db.from('profiles').select('full_name, phone, email').eq('id', me.userId).single(),
        listExtraEmails(me.db, me.userId),
        listTeamsIAmOn(me.db),
      ]);
      if (error) throw error;
      return {
        name: profile.full_name,
        phone: profile.phone,
        email: profile.email,
        extra_emails: extras,
        teams_of_others: teams.map((t) => ({
          team_id: t.id,
          owner_id: t.owner_id,
          owner: t.owner_name,
          team: teamName(t),
          has_shared_spaces: t.shared || undefined,
          may: t.role,
          everything: t.everything,
          invitation_to_answer: !t.joined || undefined,
        })),
        only_the_person_can: {
          'add or change the card': page('/money'),
          'add the bank account for payouts': page('/money'),
          'accept the storage agreement': page('/pickups'),
          'pay for something in the shop': page('/shop'),
          'add photos': page('/stuff'),
          'change the main email': page('/account'),
          'start the plan': page('/places/plan'),
          'disconnect this AI': page('/account/ai'),
          'delete the account': page('/delete-account'),
        },
      };
    },
  });

  addTool(server, me, 'edit_account', {
    title: 'Change name or phone',
    description: 'Send only what changes. An empty phone removes it.',
    kind: 'change',
    input: { name: z.string().optional(), phone: z.string().optional() },
    run: async (_, a) => {
      const { data, error } = await me.db
        .from('profiles')
        .select('full_name, phone')
        .eq('id', me.userId)
        .single();
      if (error) throw error;
      await updateMyDetails(me.db, me.userId, {
        full_name: a.name ?? data.full_name ?? '',
        phone: a.phone ?? data.phone ?? '',
      });
      return 'Saved.';
    },
  });

  addTool(server, me, 'add_email', {
    title: 'Add an extra email',
    description:
      'Emails go to the extra address too. First without a code: we send one to that address. Then again with the code the person reads there.',
    kind: 'change',
    input: { email: z.email(), code: z.string().optional().describe('The 6 digits') },
    ask: async (_, a) =>
      `${a.code ? 'Add' : 'Send a code to'} ${a.email}, so that emails about their things and bills go there too.`,
    run: async (_, a) => {
      if (a.code) await confirmEmailCode(me.db, a.email, a.code);
      else await requestEmailCode(me.db, a.email);
      return a.code ? 'Added.' : 'The code is on its way to that address.';
    },
  });

  addTool(server, me, 'remove_email', {
    title: 'Remove an extra email',
    description: 'Not the main one.',
    kind: 'remove',
    input: { email: z.email() },
    ask: async (_, a) => `Remove ${a.email} from the account. Emails no longer go there.`,
    run: async (_, a) => {
      await removeEmail(me.db, a.email);
      return 'Removed.';
    },
  });

  addTool(server, me, 'get_team', {
    title: 'Look at their team',
    description:
      'The name of their team, the spaces that belong to it, who is on it, what each of them did lately, and the places of their own that access can be given to.',
    kind: 'look',
    input: {},
    run: async () => {
      const [members, spaces, changes, mine, places] = await Promise.all([
        listMyTeam(me.db),
        listMySpaces(me.db),
        listTeamChanges(me.db),
        getMyTeamSpace(me.db),
        listOwnPlaces(me.db, me.userId),
      ]);
      return {
        team_name: mine.name,
        shared_spaces: sharedSpaces(places).map((p) => ({ id: p.id, name: p.name })),
        members: members.map((m) => ({
          member_id: m.id,
          name: m.name,
          email: m.email,
          can: accessLine(m, spaces),
          joined: m.joined,
        })),
        places: spaces.map((s) => ({ id: s.id, name: spaceName(s), things: s.things })),
        lately: changes.map((c) => ({ at: c.at, what: changeLine(c) })),
      };
    },
  });

  addTool(server, me, 'name_team', {
    title: 'Name their team',
    description:
      'Such as a family name. It shows on shared spaces and in invitations. Empty takes the name away.',
    kind: 'change',
    input: { name: teamNameSchema },
    run: async (_, a) => {
      await nameTeam(me.db, a.name);
      return 'Saved.';
    },
  });

  addTool(server, me, 'invite_to_team', {
    title: 'Invite someone to their team',
    description:
      'Lets someone else see or manage their things. They get an email and have to say yes. They never see bills or payouts.',
    kind: 'change',
    input: { email: z.email(), ...ACCESS },
    ask: async (_, a) => `Invite ${a.email} to their team. ${await accessWords(me, a)}.`,
    run: async (_, a) => {
      await inviteToTeam(me.db, a.email, access(a));
      return 'Invited.';
    },
  });

  addTool(server, me, 'change_team_member', {
    title: 'Change what someone on their team can do',
    description: 'Replaces what they could see or manage.',
    kind: 'change',
    input: { member_id: z.uuid().describe('From get_team'), ...ACCESS },
    ask: async (_, a) => {
      const m = await member(me, a.member_id);
      return `Change what ${m.name ?? m.email} can do. ${await accessWords(me, a)}.`;
    },
    run: async (_, a) => {
      await changeTeamMember(me.db, a.member_id, access(a));
      return 'Changed.';
    },
  });

  addTool(server, me, 'remove_team_member', {
    title: 'Take someone off their team',
    description: 'They can no longer see the person’s things.',
    kind: 'remove',
    input: { member_id: z.uuid().describe('From get_team') },
    ask: async (_, a) => {
      const m = await member(me, a.member_id);
      return `Take ${m.name ?? m.email} off their team. They can then no longer see anything.`;
    },
    run: async (_, a) => {
      await removeTeamMember(me.db, a.member_id);
      return 'Removed.';
    },
  });

  addTool(server, me, 'answer_team_invitation', {
    title: 'Answer an invitation, or leave a team',
    description: 'For the teams of others, from get_account.',
    kind: 'change',
    input: { team_id: z.uuid(), answer: z.enum(['accept', 'decline', 'leave']) },
    ask: async (_, a) => {
      const team = (await listTeamsIAmOn(me.db)).find((t) => t.id === a.team_id);
      if (!team) throw new Error('There is no such team. See get_account.');
      if (team.joined !== (a.answer === 'leave'))
        throw new Error(
          team.joined ? 'They are already on that team.' : 'They have not joined yet.',
        );
      const words = { accept: 'Join', decline: 'Say no to', leave: 'Leave' }[a.answer];
      return `${words} the team of ${team.owner_name}${team.team_name ? `, ${team.team_name}` : ''}.`;
    },
    run: async (_, a) => {
      if (a.answer === 'leave') await removeTeamMember(me.db, a.team_id);
      else await answerTeamInvitation(me.db, a.team_id, a.answer === 'accept');
      return 'Done.';
    },
  });

  addTool(server, me, 'share_with_team_owner', {
    title: 'Share their own things with whoever started a team',
    description:
      'A team works one way: whoever started it does not see what its members own. This lets them see everything of the person’s own too. For the teams of others, from get_account. To stop it, use remove_team_member.',
    kind: 'change',
    input: { team_id: z.uuid(), may: ACCESS.may },
    ask: async (_, a) => {
      const team = (await listTeamsIAmOn(me.db)).find((t) => t.id === a.team_id && t.joined);
      if (!team) throw new Error('They are not on that team. See get_account.');
      const words = shareBackWords(team);
      return `${words.question} ${words.detail} ${a.may === 'manage' ? words.manage : words.look}.`;
    },
    run: async (_, a) => {
      await shareBack(me.db, a.team_id, a.may);
      return 'Shared.';
    },
  });

  addTool(server, me, 'send_feedback', {
    title: 'Send feedback to STOR.IST',
    description: 'A message to the people who run STOR.IST: a problem, a question or an idea.',
    kind: 'change',
    input: { message: z.string().trim().min(1).max(2000) },
    run: async (_, a) => {
      await sendFeedback(me.db, { id: a.newId, message: a.message, screen: 'Their own AI' });
      return 'Sent.';
    },
  });
}
