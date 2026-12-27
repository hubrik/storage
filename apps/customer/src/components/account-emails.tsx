// The emails on an account: the main one, the extra ones, and adding another with a code.
import {
  confirmEmailCode,
  emailSchema,
  listExtraEmails,
  makeMainEmail,
  otpSchema,
  removeEmail,
  requestEmailCode,
  type Profile,
} from '@storage/api';
import { radii } from '@storage/ui';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { CodeField } from '@/components/code-field';
import { Confirm } from '@/components/confirm';
import { Body, Button, Field, Outcome } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { themedStyles, useColors } from '@/lib/theme';

type Result = { text: string; ok?: boolean };
type Asking = { email: string; what: 'main' | 'remove' };

export function AccountEmails({
  profile,
  onMainChanged,
}: {
  profile: Profile;
  onMainChanged: () => Promise<void>;
}) {
  const colors = useColors();
  const styles = useStyles();
  const [extras, setExtras] = useState<string[]>();
  const [loadError, setLoadError] = useState(false);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [changing, setChanging] = useState(false);
  /** Shown under the email it is about, or under the list once that email has moved or gone. */
  const [result, setResult] = useState<(Result & { email?: string }) | null>(null);

  const load = useCallback(async () => {
    try {
      setExtras(await listExtraEmails(supabase, profile.id));
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, [profile.id]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function change({ email, what }: Asking) {
    setChanging(true);
    setResult(null);
    try {
      if (what === 'main') {
        await makeMainEmail(supabase, email);
        await onMainChanged();
      } else {
        await removeEmail(supabase, email);
      }
      await load();
      setResult({
        ok: true,
        text: what === 'main' ? `You now sign in with ${email}.` : `${email} was removed.`,
      });
    } catch (e) {
      setResult({ email, text: plainError(e) });
    } finally {
      setAsking(null);
      setChanging(false);
    }
  }

  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.title}>
        Emails
      </Text>
      <Body muted>You sign in with your main email. Bills and notices go to every email here.</Body>
      <View style={styles.card}>
        <Text style={styles.email}>{profile.email}</Text>
        <Text style={styles.tag}>Main email</Text>
      </View>
      {!extras && !loadError && <ActivityIndicator color={colors.green} />}
      {loadError && (
        <>
          <Button
            label="Load my other emails again"
            variant="secondary"
            onPress={() => void load()}
          />
          <Outcome text="Could not load your other emails. Check your connection." />
        </>
      )}
      {extras?.map((email) => (
        <View key={email} style={styles.card}>
          <Text style={styles.email}>{email}</Text>
          {asking?.email === email ? (
            <Confirm
              question={asking.what === 'main' ? `Sign in with ${email}?` : `Remove ${email}?`}
              detail={
                asking.what === 'main'
                  ? `From now on, sign-in codes go there. ${profile.email ?? 'The old one'} stays on your account.`
                  : 'It no longer gets your bills and notices.'
              }
              yes={asking.what === 'main' ? 'Yes, make it my main email' : 'Yes, remove it'}
              no="Keep it as it is"
              busy={changing}
              onYes={() => void change(asking)}
              onNo={() => setAsking(null)}
            />
          ) : (
            <>
              <Button
                label="Make main email"
                variant="secondary"
                onPress={() => {
                  setResult(null);
                  setAsking({ email, what: 'main' });
                }}
              />
              <Button
                label="Remove"
                variant="secondary"
                onPress={() => {
                  setResult(null);
                  setAsking({ email, what: 'remove' });
                }}
              />
            </>
          )}
          {result?.email === email && <Outcome text={result.text} />}
        </View>
      ))}
      {result && !result.email && <Outcome text={result.text} ok={result.ok} />}
      <AddEmail
        onStart={() => setResult(null)}
        onAdded={async (email) => {
          await load();
          setResult({ ok: true, text: `${email} was added.` });
        }}
      />
    </View>
  );
}

function AddEmail({
  onStart,
  onAdded,
}: {
  onStart: () => void;
  onAdded: (email: string) => Promise<void>;
}) {
  const styles = useStyles();
  const [step, setStep] = useState<'closed' | 'email' | 'code'>('closed');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function close() {
    setStep('closed');
    setEmail('');
    setCode('');
    setError(null);
  }

  async function send() {
    if (!emailSchema.safeParse(email).success) return setError('Enter a valid email address.');
    setBusy(true);
    setError(null);
    try {
      await requestEmailCode(supabase, email);
      setCode('');
      setStep('code');
    } catch (e) {
      setError(plainError(e, 'Could not send the code. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (busy) return;
    if (!otpSchema.safeParse(code).success)
      return setError('Enter the 6-digit code from the email.');
    setBusy(true);
    setError(null);
    try {
      await confirmEmailCode(supabase, email, code);
      await onAdded(email.trim().toLowerCase());
      close();
    } catch (e) {
      setError(plainError(e, 'Could not add the email. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  if (step === 'closed')
    return (
      <Button
        label="Add an email"
        variant="secondary"
        onPress={() => {
          onStart();
          setStep('email');
        }}
      />
    );

  return (
    <View style={styles.card}>
      {step === 'email' ? (
        <>
          <Field
            label="Email to add"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            returnKeyType="send"
            onSubmitEditing={() => void send()}
          />
          <Button label="Send a code to it" busy={busy} onPress={() => void send()} />
          {error && <Outcome text={error} />}
        </>
      ) : (
        <>
          <Body>We sent a 6-digit code to {email.trim()}. It can take a minute.</Body>
          <CodeField
            label="6-digit code"
            value={code}
            onChange={setCode}
            onSubmit={() => void confirm()}
          />
          <Button label="Add this email" busy={busy} onPress={() => void confirm()} />
          {error && <Outcome text={error} />}
          <Button
            label="Send a new code"
            variant="secondary"
            busy={busy}
            onPress={() => void send()}
          />
        </>
      )}
      <Button label="Cancel" variant="secondary" onPress={close} />
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  section: { gap: 12, marginTop: 12 },
  title: { fontFamily: type.semibold, fontSize: 20, color: colors.ink },
  card: {
    padding: 16,
    gap: 10,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  email: { fontFamily: type.semibold, fontSize: 16, color: colors.ink },
  tag: { fontFamily: type.body, fontSize: 14, color: colors.muted },
}));
