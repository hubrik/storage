// Your team: who may see or manage your things, and the teams of others you are on.
import {
  accessLine,
  changeLine,
  changeTeamMember,
  emailSchema,
  inviteToTeam,
  listMySpaces,
  listMyTeam,
  listOwnPlaces,
  listTeamChanges,
  listTeamsIShareWith,
  nameTeam,
  otherTeamLine,
  removeTeamMember,
  shareBack,
  shareBackWords,
  teamNameSchema,
  type Space,
  type Team,
  type TeamAccess,
  type TeamChange,
  type TeamMember,
  type TeamRole,
} from '@storage/api';
import { sharedSpaces } from '@storage/core';
import { radii } from '@storage/ui';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Confirm } from '@/components/confirm';
import { Body, Button, Field, Heading, Outcome } from '@/components/primitives';
import { LinkRow } from '@/components/link-row';
import { TeamAccessFields } from '@/components/team-access';
import { SlidingPage } from '@/components/slide-away';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useTeams } from '@/lib/teams';
import { themedStyles, useColors } from '@/lib/theme';

type Loaded = {
  members: TeamMember[];
  spaces: Space[];
  changes: TeamChange[];
  /** The names of the shared spaces, without what is in them. */
  shared: string[];
  /** The teams whose holder sees everything of theirs too. */
  sharedBack: string[];
};
const LOOK: TeamAccess = { role: 'view', spaceIds: null };

const nameOf = (m: TeamMember) => m.name?.trim() || m.email;

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });

export default function TeamScreen() {
  const colors = useColors();
  const styles = useStyles();
  const { teams, mine, reload: reloadTeams } = useTeams();
  const userId = useSession().session?.user.id;
  const [loaded, setLoaded] = useState<Loaded>();
  const [loadError, setLoadError] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [result, setResult] = useState<string>();

  const load = useCallback(async () => {
    try {
      const [members, spaces, changes, sharedBack, places] = await Promise.all([
        listMyTeam(supabase),
        listMySpaces(supabase),
        listTeamChanges(supabase),
        listTeamsIShareWith(supabase),
        userId ? listOwnPlaces(supabase, userId) : [],
      ]);
      setLoaded({
        members,
        spaces,
        changes,
        sharedBack,
        shared: sharedSpaces(places).map((p) => p.name),
      });
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, [userId]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const spaces = loaded?.shared ?? [];

  async function done(text: string) {
    setInviting(false);
    await load();
    setResult(text);
  }

  return (
    <SlidingPage padding={24} contentStyle={{ gap: 16 }} header={<Heading>Your team</Heading>}>
      <Body muted>
        For family, or people you work with. A shared space belongs to the team, and everyone on it
        sees what is there. They never see your bills, card or payouts. You pay for storage, and
        money from sales comes to you.
      </Body>
      <TeamName name={mine.name} onSaved={reloadTeams} />
      <LinkRow
        icon="home"
        label="Shared spaces"
        detail={
          spaces.length > 0
            ? spaces.join(', ')
            : 'None yet. Open one of your places and tap Make it a shared space.'
        }
        onPress={() => router.dismissTo('/places')}
      />

      {!loaded && !loadError && <ActivityIndicator color={colors.green} />}
      {loadError && (
        <>
          <Outcome text="Could not load your team. Check your connection." />
          <Button label="Try again" variant="secondary" onPress={() => void load()} />
        </>
      )}
      {loaded?.members.map((m) => (
        <Member
          key={m.id}
          member={m}
          spaces={loaded.spaces}
          onStart={() => setResult(undefined)}
          onDone={done}
        />
      ))}
      {result && <Outcome ok text={result} />}
      {loaded &&
        (inviting ? (
          <Invite
            spaces={loaded.spaces}
            shares={mine.shared}
            onDone={done}
            onCancel={() => setInviting(false)}
          />
        ) : (
          <Button
            label={loaded.members.length === 0 ? 'Invite someone' : 'Invite someone else'}
            onPress={() => {
              setResult(undefined);
              setInviting(true);
            }}
          />
        ))}

      {teams.length > 0 && (
        <>
          <SectionTitle>Teams you are on</SectionTitle>
          {teams.map((t) => (
            <OtherTeam
              key={t.id}
              team={t}
              sharedBack={loaded?.sharedBack.includes(t.id)}
              onShared={load}
              onLeft={reloadTeams}
            />
          ))}
        </>
      )}

      {loaded && loaded.changes.length > 0 && (
        <>
          <SectionTitle>What your team did</SectionTitle>
          <View style={styles.card}>
            {loaded.changes.map((c) => (
              <View key={`${c.id} ${c.what}`}>
                <Text style={styles.line}>{changeLine(c)}</Text>
                <Text style={styles.small}>{day(c.at)}</Text>
              </View>
            ))}
          </View>
        </>
      )}
      <Button label="Close" variant="secondary" onPress={() => router.back()} />
    </SlidingPage>
  );
}

/** What the team is called, in lists and in the invitation. */
function TeamName({ name, onSaved }: { name: string | null; onSaved: () => Promise<void> }) {
  const styles = useStyles();
  const [typed, setTyped] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function save() {
    const next = teamNameSchema.safeParse(typed);
    if (!next.success) return setError(next.error.issues[0]!.message);
    setBusy(true);
    setError(undefined);
    try {
      await nameTeam(supabase, next.data);
      await onSaved();
      setTyped(undefined);
    } catch (e) {
      setError(plainError(e, 'Could not save the name. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  if (typed === undefined)
    return (
      <View style={styles.card}>
        <View>
          <Text style={styles.small}>Name of the team</Text>
          <Text style={styles.name}>{name ?? 'No name yet'}</Text>
        </View>
        <Button
          label={name ? 'Change the name' : 'Give it a name'}
          variant="secondary"
          onPress={() => setTyped(name ?? '')}
        />
      </View>
    );
  return (
    <View style={styles.card}>
      <Field
        label="Name of the team"
        value={typed}
        onChangeText={(t) => {
          setTyped(t);
          setError(undefined);
        }}
        maxLength={40}
        autoFocus
      />
      <Text style={styles.small}>Such as The Millers, or the name of your company.</Text>
      <Button label="Save the name" busy={busy} onPress={() => void save()} />
      {error && <Outcome text={error} />}
      <Button label="Cancel" variant="secondary" onPress={() => setTyped(undefined)} />
    </View>
  );
}

function SectionTitle({ children }: { children: string }) {
  const styles = useStyles();
  return (
    <Text accessibilityRole="header" style={styles.title}>
      {children}
    </Text>
  );
}

function Invite({
  spaces,
  shares,
  onDone,
  onCancel,
}: {
  spaces: Space[];
  /** Something belongs to the team, so that is what they get to begin with. */
  shares: boolean;
  onDone: (text: string) => Promise<void>;
  onCancel: () => void;
}) {
  const styles = useStyles();
  const [email, setEmail] = useState('');
  const [access, setAccess] = useState<TeamAccess>({ ...LOOK, spaceIds: shares ? [] : null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function send() {
    if (!emailSchema.safeParse(email).success) return setError('Enter a valid email address.');
    setBusy(true);
    setError(undefined);
    try {
      await inviteToTeam(supabase, email, access);
      await onDone(`We sent an invitation to ${email.trim().toLowerCase()}.`);
    } catch (e) {
      setError(plainError(e, 'Could not send the invitation. Try again.'));
      setBusy(false);
    }
  }

  return (
    <View style={styles.card}>
      <Field
        label="Their email"
        value={email}
        onChangeText={(t) => {
          setEmail(t);
          setError(undefined);
        }}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        maxLength={254}
      />
      <TeamAccessFields
        value={access}
        spaces={spaces}
        onChange={(next) => {
          setAccess(next);
          setError(undefined);
        }}
      />
      <Text style={styles.small}>
        They sign in to the app with this email and say yes. Until then they see nothing.
      </Text>
      <Button label="Send the invitation" busy={busy} onPress={() => void send()} />
      {error && <Outcome text={error} />}
      <Button label="Cancel" variant="secondary" onPress={onCancel} />
    </View>
  );
}

function Member({
  member,
  spaces,
  onStart,
  onDone,
}: {
  member: TeamMember;
  spaces: Space[];
  onStart: () => void;
  onDone: (text: string) => Promise<void>;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState<'change' | 'remove'>();
  const [access, setAccess] = useState(LOOK);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const name = nameOf(member);

  function start(what: 'change' | 'remove') {
    onStart();
    setError(undefined);
    setAccess({
      role: member.role,
      // A place that is empty now is not in the list, so saving takes it off.
      spaceIds: member.everything
        ? null
        : member.space_ids.filter((id) => spaces.some((s) => s.id === id)),
    });
    setOpen(what);
  }

  async function run(action: () => Promise<void>, text: string) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
      setOpen(undefined);
      await onDone(text);
    } catch (e) {
      setError(plainError(e, 'That did not work. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.card}>
      <View>
        <Text style={styles.name}>{name}</Text>
        {name !== member.email && <Text style={styles.small}>{member.email}</Text>}
        <Text style={styles.small}>{accessLine(member, spaces)}</Text>
        {!member.joined && <Text style={styles.waiting}>Waiting for them to say yes</Text>}
      </View>
      {open === 'change' && (
        <>
          <TeamAccessFields value={access} spaces={spaces} onChange={setAccess} />
          <Button
            label="Save"
            busy={busy}
            onPress={() =>
              void run(
                () => changeTeamMember(supabase, member.id, access),
                `Saved what ${name} can do.`,
              )
            }
          />
          <Button label="Cancel" variant="secondary" onPress={() => setOpen(undefined)} />
        </>
      )}
      {open === 'remove' && (
        <Confirm
          question={
            member.joined ? `Take ${name} off your team?` : `Take back the invitation to ${name}?`
          }
          detail={member.joined ? 'They stop seeing your things right away.' : undefined}
          yes={member.joined ? 'Yes, take them off' : 'Yes, take it back'}
          no="Keep it as it is"
          busy={busy}
          onYes={() =>
            void run(
              () => removeTeamMember(supabase, member.id),
              member.joined
                ? `${name} is off your team.`
                : `The invitation to ${name} is taken back.`,
            )
          }
          onNo={() => setOpen(undefined)}
        />
      )}
      {!open && (
        <>
          <Button
            label="Change what they can do"
            variant="secondary"
            onPress={() => start('change')}
          />
          <Button
            label={member.joined ? 'Take off the team' : 'Take back the invitation'}
            variant="secondary"
            onPress={() => start('remove')}
          />
        </>
      )}
      {error && <Outcome text={error} />}
    </View>
  );
}

function OtherTeam({
  team,
  sharedBack,
  onShared,
  onLeft,
}: {
  team: Team;
  /** Whoever started it sees their own things too. Undefined until it is known. */
  sharedBack?: boolean;
  onShared: () => Promise<void>;
  onLeft: () => Promise<void>;
}) {
  const styles = useStyles();
  const [asking, setAsking] = useState<'leave' | 'share'>();
  const [shared, setShared] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function leave() {
    setBusy(true);
    setError(undefined);
    try {
      await removeTeamMember(supabase, team.id);
      await onLeft();
    } catch (e) {
      setError(plainError(e, 'That did not work. Try again.'));
    } finally {
      setBusy(false);
      setAsking(undefined);
    }
  }

  const words = shareBackWords(team);
  async function share(role: TeamRole) {
    setBusy(true);
    setError(undefined);
    try {
      await shareBack(supabase, team.id, role);
      await onShared();
      setShared(words.done);
      setAsking(undefined);
    } catch (e) {
      setError(plainError(e, 'That did not work. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.card}>
      <View>
        <Text style={styles.name}>{team.team_name ?? team.owner_name}</Text>
        {team.team_name && <Text style={styles.small}>Team of {team.owner_name}</Text>}
        <Text style={styles.small}>{otherTeamLine(team)}</Text>
        {sharedBack && <Text style={styles.small}>{words.shared}</Text>}
      </View>
      {shared && sharedBack && <Outcome ok text={shared} />}
      {asking === 'share' && (
        <>
          <Text accessibilityRole="alert" style={styles.name}>
            {words.question}
          </Text>
          <Text style={styles.small}>{words.detail}</Text>
          <Button label={words.look} busy={busy} onPress={() => void share('view')} />
          <Button
            label={words.manage}
            variant="secondary"
            busy={busy}
            onPress={() => void share('manage')}
          />
          <Button
            label="Keep them private"
            variant="secondary"
            busy={busy}
            onPress={() => setAsking(undefined)}
          />
        </>
      )}
      {asking === 'leave' && (
        <Confirm
          question={`Leave ${team.team_name ?? `the team of ${team.owner_name}`}?`}
          detail={`You stop seeing what the team has, and what you added stays there. They can invite you again.${sharedBack ? ` ${words.leaving}` : ''}`}
          yes="Yes, leave"
          no="Stay"
          busy={busy}
          onYes={() => void leave()}
          onNo={() => setAsking(undefined)}
        />
      )}
      {!asking && (
        <>
          {sharedBack === false && (
            <Button label={words.start} variant="secondary" onPress={() => setAsking('share')} />
          )}
          <Button label="Leave this team" variant="secondary" onPress={() => setAsking('leave')} />
        </>
      )}
      {error && <Outcome text={error} />}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  title: { marginTop: 12, fontFamily: type.semibold, fontSize: 20, color: colors.ink },
  card: {
    padding: 16,
    gap: 12,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  name: { fontFamily: type.semibold, fontSize: 17, color: colors.ink },
  line: { fontFamily: type.body, fontSize: 15, lineHeight: 21, color: colors.ink },
  small: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  waiting: { fontFamily: type.semibold, fontSize: 14, lineHeight: 20, color: colors.saleOrange },
}));
