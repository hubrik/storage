import { deleteAccount, getDeletionBlockers, getHomePlan } from '@storage/api';
import { APPLE_SUBSCRIPTIONS_URL } from '@storage/core';

import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, ErrorText, Heading } from '@/components/primitives';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';

export default function DeleteAccount() {
  const colors = useColors();
  const [blockers, setBlockers] = useState<string[]>();
  const me = useSession().profile?.id;
  const [paysApple, setPaysApple] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getDeletionBlockers(supabase)
      .then(setBlockers)
      .catch((e) => setError(plainError(e, 'Could not check your account. Try again.')));
  }, []);

  useEffect(() => {
    if (!me) return;
    getHomePlan(supabase, me)
      .then((plan) => setPaysApple(plan.source === 'apple' && !plan.cancels))
      .catch(() => undefined);
  }, [me]);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(supabase);
      // The sign-in is gone on the server, so only this phone has to forget it.
      await supabase.auth.signOut({ scope: 'local' });
    } catch (e) {
      setError(plainError(e, 'Could not delete your account. Try again.'));
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
        <Heading>Delete your account</Heading>
        <Body>
          We remove your name, contact details, addresses, card, photos and messages. This cannot be
          undone.
        </Body>
        <Body muted>
          We keep bills, sales and payouts, without your name on them, because the law requires it.
        </Body>
        {paysApple && (
          <>
            <Body>
              You pay for Unlimited through Apple, and only you can stop that. Cancel it first, or
              Apple goes on charging you.
            </Body>
            <Button
              label="Open my Apple subscriptions"
              variant="secondary"
              onPress={() => void Linking.openURL(APPLE_SUBSCRIPTIONS_URL)}
            />
          </>
        )}
        {!blockers && !error && <ActivityIndicator color={colors.green} />}
        {blockers && blockers.length > 0 && (
          <>
            <Body>You can delete your account once this is done:</Body>
            {blockers.map((b) => (
              <Body key={b}>• {b}</Body>
            ))}
            <Button
              label="Ask us for help"
              onPress={() =>
                router.push({ pathname: '/feedback', params: { from: 'Delete account' } })
              }
            />
          </>
        )}
        {error && <ErrorText>{error}</ErrorText>}
        {blockers?.length === 0 &&
          (asking ? (
            <Button label="Yes, delete it for good" busy={busy} onPress={() => void remove()} />
          ) : (
            <Button label="Delete my account" onPress={() => setAsking(true)} />
          ))}
        <Button label="Keep my account" variant="secondary" onPress={() => router.back()} />
      </ScrollView>
    </SafeAreaView>
  );
}
