import { emailSchema, otpSchema, sendEmailCode, verifyEmailCode } from '@storage/api';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, ErrorText, Field, Heading, Screen } from '@/components/primitives';
import { supabase } from '@/lib/supabase';

export default function SignIn() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendCode() {
    setError(null);
    if (!emailSchema.safeParse(email).success) return setError('Enter a valid email address.');
    setBusy(true);
    try {
      await sendEmailCode(supabase, email);
      setSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send the code. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setError(null);
    if (!otpSchema.safeParse(code).success)
      return setError('Enter the 6-digit code from the email.');
    setBusy(true);
    try {
      await verifyEmailCode(supabase, email, code);
    } catch {
      setError('That code did not work. Check it, or ask for a new one.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Screen>
          <Heading>Storage.ai</Heading>
          {!sent ? (
            <>
              <Body muted>Sign in with your email. We will send you a 6-digit code.</Body>
              <Field
                label="Email"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                textContentType="emailAddress"
                returnKeyType="send"
                onSubmitEditing={sendCode}
              />
              {error && <ErrorText>{error}</ErrorText>}
              <Button label="Send me a code" onPress={sendCode} busy={busy} />
              <Button
                label="Privacy policy"
                variant="secondary"
                onPress={() => router.push({ pathname: '/legal', params: { kind: 'privacy' } })}
              />
            </>
          ) : (
            <>
              <Body muted>We sent a code to {email}.</Body>
              <Field
                label="6-digit code"
                value={code}
                onChangeText={setCode}
                keyboardType="number-pad"
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                maxLength={6}
                onSubmitEditing={verify}
              />
              {error && <ErrorText>{error}</ErrorText>}
              <Button label="Sign in" onPress={verify} busy={busy} />
              <Button
                label="Use a different email"
                variant="secondary"
                onPress={() => setSent(false)}
              />
            </>
          )}
        </Screen>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
