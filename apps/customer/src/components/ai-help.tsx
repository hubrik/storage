// We ask before anything of theirs goes to an AI service, and they can change their answer.
import { setAiAllowed } from '@storage/api';
import { AI_HELP } from '@storage/core';
import { radii } from '@storage/ui';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { SectionTitle } from '@/components/back-screen';
import { Body, Button, Outcome } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { themedStyles } from '@/lib/theme';

function useAnswer(onAnswered?: (yes: boolean) => unknown) {
  const { refreshProfile } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function answer(yes: boolean) {
    setBusy(true);
    setError(undefined);
    try {
      await setAiAllowed(supabase, yes);
      await refreshProfile();
      await onAnswered?.(yes);
    } catch (e) {
      setError(plainError(e, 'That did not work. Try again.'));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, answer };
}

/** The question, until they answer it. After a no, one line that says so. */
export function AiQuestion({ onAnswered }: { onAnswered?: (yes: boolean) => unknown }) {
  const styles = useStyles();
  const { profile } = useSession();
  const { busy, error, answer } = useAnswer(onAnswered);
  if (!profile || profile.ai_allowed) return null;
  if (profile.ai_allowed === false) return <Body muted>{AI_HELP.offHere}</Body>;
  return (
    <View style={styles.box}>
      <Text accessibilityRole="header" style={styles.title}>
        {AI_HELP.title}
      </Text>
      <Text style={styles.text}>{AI_HELP.what}</Text>
      <Text style={styles.text}>{AI_HELP.privacy}</Text>
      <Text style={styles.text}>{AI_HELP.later}</Text>
      <Button label={AI_HELP.yes} busy={busy} onPress={() => void answer(true)} />
      <Button
        label={AI_HELP.no}
        variant="secondary"
        busy={busy}
        onPress={() => void answer(false)}
      />
      {error && <Outcome text={error} />}
    </View>
  );
}

/** Under Account: how it stands, and the other way around. */
export function AiSetting() {
  const { profile } = useSession();
  const { busy, error, answer } = useAnswer();
  if (!profile) return null;
  const on = profile.ai_allowed === true;
  return (
    <View style={{ gap: 10 }}>
      <SectionTitle>AI help</SectionTitle>
      <Body>{on ? AI_HELP.on : profile.ai_allowed === false ? AI_HELP.off : AI_HELP.notAsked}</Body>
      {!on && <Body muted>{AI_HELP.what}</Body>}
      <Body muted>{AI_HELP.privacy}</Body>
      <Button
        label={on ? AI_HELP.turnOff : AI_HELP.turnOn}
        variant="secondary"
        busy={busy}
        onPress={() => void answer(!on)}
      />
      {error && <Outcome text={error} />}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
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
