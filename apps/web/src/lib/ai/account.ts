import 'server-only';
import {
  accessLine,
  answerTeamInvitation,
  changeLine,
  getMyTeamSpace,
  listExtraEmails,
  listMySpaces,
  listMyTeam,
  listOwnPlaces,
  listTeamChanges,
  listTeamsIAmOn,
  nameTeam,
  removeEmail,
  removeTeamMember,
  sendFeedback,
  spaceName,
  teamName,
  teamNameSchema,
  updateMyDetails,
} from '@storage/api';
import { sharedSpaces } from '@storage/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { addTool, page, type Asker } from './tool';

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
          'ask for a payout': page('/money'),
          'add an extra email': page('/account'),
          'let someone onto their team, change what they can do, or join a team':
            page('/account/team'),
          'add a helper to their hosting': page('/places/host'),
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
      'The name of their team, the spaces that belong to it, who is on it, what each of them did lately, and the places of their own.',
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

  addTool(server, me, 'leave_team', {
    title: 'Say no to an invitation, or leave a team',
    description:
      'For the teams of others, from get_account. Only the person can say yes to an invitation.',
    kind: 'remove',
    input: { team_id: z.uuid() },
    ask: async (_, a) => {
      const team = (await listTeamsIAmOn(me.db)).find((t) => t.id === a.team_id);
      if (!team) throw new Error('There is no such team. See get_account.');
      return `${team.joined ? 'Leave' : 'Say no to'} the team of ${team.owner_name}${team.team_name ? `, ${team.team_name}` : ''}.`;
    },
    run: async (_, a) => {
      const team = (await listTeamsIAmOn(me.db)).find((t) => t.id === a.team_id);
      if (team?.joined) await removeTeamMember(me.db, a.team_id);
      else await answerTeamInvitation(me.db, a.team_id, false);
      return 'Done.';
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
