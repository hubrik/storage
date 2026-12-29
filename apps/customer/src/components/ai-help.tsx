// We ask before anything of theirs goes to an AI service, and they can change their answer.
import { setAiChoices, type AiChoices } from '@storage/api';
import { AI_CHOICES, AI_HELP } from '@storage/core';
import { radii } from '@storage/ui';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { SectionTitle } from '@/components/back-screen';
import { CheckRow } from '@/components/check-row';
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
  async function answer(choices: AiChoices) {
    setBusy(true);
    setError(undefined);
    try {
      await setAiChoices(supabase, choices);
      await refreshProfile();
      await onAnswered?.(choices.suggest === true);
    } catch (e) {
      setError(plainError(e, 'That did not work. Try again.'));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, answer };
}

/** The question, until they answer it. After a no, one line that says so. */
export function AiQuestion({
  about = 'suggest',
  onAnswered,
}: {
  /** What waits for the answer: a suggestion from a photo, or sorting by itself. */
  about?: 'suggest' | 'auto';
  onAnswered?: (yes: boolean) => unknown;
}) {
  const styles = useStyles();
  const { profile } = useSession();
  const { busy, error, answer } = useAnswer(onAnswered);
  if (!profile) return null;
  const chosen = about === 'auto' ? profile.ai_auto : profile.ai_allowed;
  if (chosen) return null;
  if (chosen === false) return <Body muted>{AI_HELP.offHere}</Body>;
  return (
    <View style={styles.box}>
      <Text accessibilityRole="header" style={styles.title}>
        {AI_HELP.title}
      </Text>
      <Text style={styles.text}>{AI_HELP.what}</Text>
      <Text style={styles.text}>{AI_HELP.asked}</Text>
      <Text style={styles.text}>{AI_HELP.always}</Text>
      <Text style={styles.text}>{AI_HELP.privacy}</Text>
      <Text style={styles.text}>{AI_HELP.later}</Text>
      <Button
        label={AI_HELP.onlyAsked}
        busy={busy}
        onPress={() => void answer({ suggest: true, auto: false })}
      />
      <Button
        label={AI_HELP.yes}
        busy={busy}
        onPress={() => void answer({ suggest: true, auto: true })}
      />
      <Button
        label={AI_HELP.no}
        variant="secondary"
        busy={busy}
        onPress={() => void answer({ suggest: false, auto: false })}
      />
      {error && <Outcome text={error} />}
    </View>
  );
}

/** Under Account: each choice on its own. */
export function AiSetting() {
  const { profile } = useSession();
  const { busy, error, answer } = useAnswer();
  if (!profile) return null;
  const on = {
    suggest: profile.ai_allowed === true,
    auto: profile.ai_auto === true,
    team: profile.ai_team === true,
  };
  return (
    <View style={{ gap: 10 }}>
      <SectionTitle>AI help</SectionTitle>
      <Body>
        Tick when we may send names and photos of your things to Anthropic, an AI service in the
        United States.
      </Body>
      {AI_CHOICES.map(({ choice, label, detail }) => (
        <CheckRow
          key={choice}
          label={label}
          detail={detail}
          on={on[choice]}
          onPress={() => {
            if (!busy) void answer({ [choice]: !on[choice] });
          }}
        />
      ))}
      <Body muted>{AI_HELP.privacy}</Body>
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
