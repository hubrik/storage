// The team's second sign-in step: type the code from an authenticator app, or set one up.
import {
  confirmAuthenticator,
  enterSecondStep,
  mustDoSecondStep,
  otpSchema,
  startAuthenticator,
  type NewAuthenticator,
} from '@storage/api';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CodeField } from '@/components/code-field';
import { Body, Button, Card, ErrorText, Heading, Screen } from '@/components/primitives';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';

export default function SecondStep() {
  const colors = useColors();
  const { secondStep, refreshSecondStep } = useSession();
  const [adding, setAdding] = useState<NewAuthenticator>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const must = !!secondStep && mustDoSecondStep(secondStep);
  // It stood in the way of the app: open that now. The other way in is from My account.
  const stoodInTheWay = useRef(must);
  useEffect(() => {
    if (stoodInTheWay.current && !must) router.replace('/');
    stoodInTheWay.current = must;
  }, [must]);
  const typing = secondStep === 'enter' || !!adding;

  async function run(work: () => Promise<void>) {
    setError(undefined);
    setBusy(true);
    try {
      await work();
    } catch (e) {
      setError(plainError(e));
    } finally {
      setBusy(false);
    }
  }

  const start = () => run(async () => setAdding(await startAuthenticator(supabase)));
  const check = () => {
    if (busy) return;
    if (!otpSchema.safeParse(code).success)
      return setError('Enter the 6-digit code from your authenticator app.');
    return run(async () => {
      if (adding) await confirmAuthenticator(supabase, adding.id, code);
      else await enterSecondStep(supabase, code);
      setCode('');
      setAdding(undefined);
      await refreshSecondStep();
    });
  };
  const openApp = () =>
    run(async () => {
      try {
        await Linking.openURL(adding!.uri);
      } catch {
        throw new Error('No authenticator app opened. Install one, or type the key into it.');
      }
    });

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Screen>
          <Heading>Second sign-in step</Heading>
          {secondStep === 'done' && !adding && (
            <Body>
              It is on. You type a code from your authenticator app each time you sign in. Change it
              in the back office, under your name.
            </Body>
          )}
          {secondStep === 'enter' && (
            <Body>Open your authenticator app and type the code it shows for STOR.IST.</Body>
          )}
          {(secondStep === 'set_up' || secondStep === 'offered') && !adding && (
            <>
              <Body>
                {secondStep === 'set_up'
                  ? 'Everyone on the team now signs in with a second step. '
                  : 'This keeps customers’ things safe, even if someone gets into your email. '}
                After the emailed code, you also type a code from an app on your phone.
              </Body>
              <Body muted>
                You need an authenticator app, such as Google Authenticator, Microsoft Authenticator
                or the Passwords app on an iPhone.
              </Body>
            </>
          )}
          {adding && (
            <>
              <Button label="Add it to my authenticator app" onPress={() => void openApp()} />
              <Card>
                <Body muted>Or type this key into the app yourself. Hold it to copy it.</Body>
                <Text selectable style={{ fontSize: 19, letterSpacing: 1, color: colors.ink }}>
                  {adding.secret}
                </Text>
              </Card>
              <Body>Then come back and type the code that the app shows.</Body>
            </>
          )}
          {typing && (
            <CodeField
              label="6-digit code"
              value={code}
              onChange={setCode}
              onSubmit={() => void check()}
            />
          )}
          {error && <ErrorText>{error}</ErrorText>}
          {typing ? (
            <Button
              label={adding ? 'Turn it on' : 'Continue'}
              onPress={() => void check()}
              busy={busy}
            />
          ) : (
            secondStep !== 'done' && (
              <Button label="Set it up" onPress={() => void start()} busy={busy} />
            )
          )}
          {secondStep === 'enter' && (
            <Body muted>Lost the phone with the app? Ask an admin to reset your second step.</Body>
          )}
          {must ? (
            <Button
              label="Sign out"
              variant="secondary"
              onPress={() => void supabase.auth.signOut()}
            />
          ) : (
            <Button label="Back" variant="secondary" onPress={() => router.back()} />
          )}
        </Screen>
      </ScrollView>
    </SafeAreaView>
  );
}
