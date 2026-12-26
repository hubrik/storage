import { sendFeedback } from '@storage/api';

import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, ErrorText, Field, Heading } from '@/components/primitives';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';

export default function Feedback() {
  const colors = useColors();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const [message, setMessage] = useState('');
  const [id] = useState(() => Crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      await sendFeedback(supabase, {
        id,
        message,
        screen: from,
        appVersion: Constants.expoConfig?.version,
      });
      setSent(true);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Could not send. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
        <Heading>Send us feedback</Heading>
        {sent ? (
          <>
            <Body>
              Thank you. We read every message, and we will get back to you if you asked something.
            </Body>
            <Button label="Done" onPress={() => router.back()} />
          </>
        ) : (
          <>
            <Body muted>Something confusing, broken, or a wish? Tell us in your own words.</Body>
            <Field
              label="Your message"
              multiline
              numberOfLines={6}
              maxLength={2000}
              value={message}
              onChangeText={setMessage}
              style={{ minHeight: 140, paddingVertical: 12, textAlignVertical: 'top' }}
            />
            {error && <ErrorText>{error}</ErrorText>}
            <Button label="Send" busy={busy} onPress={send} />
            <Button label="Cancel" variant="secondary" onPress={() => router.back()} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
