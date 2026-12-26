// Your team: who may see or manage your things, and the teams of others you are on.
import {
  changeTeamMember,
  emailSchema,
  inviteToTeam,
  listMySpaces,
  listMyTeam,
  listTeamChanges,
  removeTeamMember,
  type Space,
  type Team,
  type TeamAccess,
  type TeamChange,
  type TeamMember,
} from '@storage/api';
import { radii } from '@storage/ui';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Confirm } from '@/components/confirm';
import { Body, Button, Field, Heading, Outcome } from '@/components/primitives';
import { spaceName, TeamAccessFields } from '@/components/team-access';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { useTeams } from '@/lib/teams';
import { themedStyles, useColors } from '@/lib/theme';

type Loaded = { members: TeamMember[]; spaces: Space[]; changes: TeamChange[] };
const LOOK: TeamAccess = { role: 'view', spaceIds: null };

const nameOf = (m: TeamMember) => m.name?.trim() || m.email;

/** "Can manage everything", "Can see Bin B-14 and Bin B-21" */
function accessLine(m: TeamMember, spaces: Space[]): string {
  const can = m.role === 'manage' ? 'Can manage' : 'Can see';
  if (m.everything) return `${can} everything`;
  const names = spaces.filter((s) => m.space_ids.includes(s.id)).map(spaceName);
  if (names.length === 0) return `${can} places that are empty now`;
  return `${can} ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`}`;
}

function changeLine({ who, what, thing }: TeamChange): string {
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

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });

export default function TeamScreen() {
  const colors = useColors();
  const styles = useStyles();
  const { teams, reload: reloadTeams } = useTeams();
  const [loaded, setLoaded] = useState<Loaded>();
  const [loadError, setLoadError] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [result, setResult] = useState<string>();

  const load = useCallback(async () => {
    try {
      const [members, spaces, changes] = await Promise.all([
        listMyTeam(supabase),
        listMySpaces(supabase),
        listTeamChanges(supabase),
      ]);
      setLoaded({ members, spaces, changes });
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function done(text: string) {
    setInviting(false);
    await load();
    setResult(text);
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView
        contentContainerStyle={{ padding: 24, gap: 16 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Heading>Your team</Heading>
        <Body muted>
          Let others see or manage your things, such as family or a colleague. They never see your
          bills, card or payouts. You pay for storage, and money from sales comes to you.
        </Body>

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
            <Invite spaces={loaded.spaces} onDone={done} onCancel={() => setInviting(false)} />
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
              <OtherTeam key={t.id} team={t} onLeft={reloadTeams} />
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
      </ScrollView>
    </SafeAreaView>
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

const missingPlaces = (a: TeamAccess) =>
  a.spaceIds?.length === 0 ? 'Pick at least one place, or choose Everything.' : undefined;

function Invite({
  spaces,
  onDone,
  onCancel,
}: {
  spaces: Space[];
  onDone: (text: string) => Promise<void>;
  onCancel: () => void;
}) {
  const styles = useStyles();
  const [email, setEmail] = useState('');
  const [access, setAccess] = useState(LOOK);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function send() {
    if (!emailSchema.safeParse(email).success) return setError('Enter a valid email address.');
    const missing = missingPlaces(access);
    if (missing) return setError(missing);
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
            onPress={() => {
              const missing = missingPlaces(access);
              if (missing) return setError(missing);
              void run(
                () => changeTeamMember(supabase, member.id, access),
                `Saved what ${name} can do.`,
              );
            }}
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

function OtherTeam({ team, onLeft }: { team: Team; onLeft: () => Promise<void> }) {
  const styles = useStyles();
  const [asking, setAsking] = useState(false);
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
      setAsking(false);
    }
  }

  return (
    <View style={styles.card}>
      <View>
        <Text style={styles.name}>{team.owner_name}</Text>
        <Text style={styles.small}>
          You can {team.role === 'manage' ? 'manage' : 'see'}{' '}
          {team.everything ? 'all of their things' : 'some of their things'}
        </Text>
      </View>
      {asking ? (
        <Confirm
          question={`Leave the team of ${team.owner_name}?`}
          detail="You stop seeing their things. They can invite you again."
          yes="Yes, leave"
          no="Stay"
          busy={busy}
          onYes={() => void leave()}
          onNo={() => setAsking(false)}
        />
      ) : (
        <Button label="Leave this team" variant="secondary" onPress={() => setAsking(true)} />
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
