// For people on someone's team: whose things to show, and invitations to answer.
import type { Team } from '@storage/api';
import { radii } from '@storage/ui';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Button, Outcome } from '@/components/primitives';
import { Pill } from '@/components/shop-filters';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { tapped } from '@/lib/tap';
import { useTeams } from '@/lib/teams';
import { themedStyles } from '@/lib/theme';

/** Nothing for the many who are on no team and share nothing. */
export function WhoseThings() {
  const styles = useStyles();
  const { all, current, choose } = useTeams();
  if (all.length < 2) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.bleed}
      contentContainerStyle={styles.bleedInside}
    >
      <View role="group" aria-label="Whose things" style={styles.row}>
        {all.map((i) => (
          <Pill
            key={i.key}
            label={i.label}
            on={current.key === i.key}
            onPress={() => {
              tapped();
              choose(i.key);
            }}
          />
        ))}
      </View>
    </ScrollView>
  );
}

export function Invitations() {
  const { invitations } = useTeams();
  return invitations.map((i) => <Invitation key={i.id} invitation={i} />);
}

function Invitation({ invitation }: { invitation: Team }) {
  const styles = useStyles();
  const { answer } = useTeams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function say(yes: boolean) {
    setBusy(true);
    setError(undefined);
    try {
      await answer(invitation, yes);
    } catch (e) {
      setError(plainError(e, 'That did not work. Try again.'));
      setBusy(false);
    }
  }

  const what = invitation.everything
    ? 'their things'
    : invitation.own
      ? 'some of their things'
      : 'what the team shares';
  const team = invitation.team_name;
  return (
    <View style={styles.box}>
      <Text accessibilityRole="header" style={styles.title}>
        {invitation.owner_name} invited you to {team ?? 'their team'}
      </Text>
      <Text style={styles.text}>
        {invitation.role === 'manage'
          ? `You can see and manage ${what}.`
          : `You can see ${what}, not change them.`}{' '}
        You pay nothing for them, and your own things stay private.
      </Text>
      <Button
        label={team ? `Join ${team}` : 'Join their team'}
        busy={busy}
        onPress={() => void say(true)}
      />
      <Button label="No thanks" variant="secondary" busy={busy} onPress={() => void say(false)} />
      {error && <Outcome text={error} />}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  bleed: { marginHorizontal: -20, marginTop: 10, flexGrow: 0 },
  bleedInside: { paddingHorizontal: 20 },
  row: { flexDirection: 'row', gap: 8 },
  box: {
    padding: 16,
    gap: 10,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.green,
    backgroundColor: colors.greenWash,
  },
  title: { fontFamily: type.semibold, fontSize: 17, lineHeight: 23, color: colors.ink },
  text: { fontFamily: type.body, fontSize: 15, lineHeight: 21, color: colors.ink },
}));
