import { sendFeedback } from '@storage/api';

import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Body, Button, ErrorText, Field, Heading } from '@/components/primitives';
import { SlidingPage } from '@/components/slide-away';
import { supabase } from '@/lib/supabase';

export default function Feedback() {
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
    <SlidingPage
      padding={24}
      contentStyle={{ gap: 16 }}
      header={<Heading>Send us feedback</Heading>}
    >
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
    </SlidingPage>
  );
}
