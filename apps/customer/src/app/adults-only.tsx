// Asked once, before anything else in the app. Accounts made before we asked see it too.
import { confirmAdult } from '@storage/api';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CheckRow } from '@/components/check-row';
import { Body, Button, ErrorText, Heading } from '@/components/primitives';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';

export default function AdultsOnly() {
  const colors = useColors();
  const { refreshProfile } = useSession();
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function goOn() {
    if (!adult) return setError('Tick the box if you are 19 or older.');
    setBusy(true);
    setError(undefined);
    try {
      await confirmAdult(supabase);
      await refreshProfile();
    } catch {
      setError('Could not continue. Check your connection and try again.');
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
        <Heading>One question first</Heading>
        <Body>
          STOR.IST is for people 19 and older. We ask everyone once, also people on a team.
        </Body>
        <CheckRow
          label="I am 19 or older"
          on={adult}
          onPress={() => {
            setAdult(!adult);
            setError(undefined);
          }}
        />
        {error && <ErrorText>{error}</ErrorText>}
        <Button label="Continue" busy={busy} onPress={() => void goOn()} />
        <Body muted>
          Not 19 yet? You can delete the account. An adult at home can make one, and you can help
          them.
        </Body>
        <Button
          label="Delete my account"
          variant="secondary"
          onPress={() => router.push('/delete-account')}
        />
        <Button label="Sign out" variant="secondary" onPress={() => void supabase.auth.signOut()} />
      </ScrollView>
    </SafeAreaView>
  );
}
