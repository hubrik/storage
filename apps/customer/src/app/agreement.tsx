// Shown until the customer accepts the storage agreement in force: once after the welcome, and
// again when a new version is published.
import { acceptAgreement } from '@storage/api';
import { colors, radii } from '@storage/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LegalText } from '@/components/legal-text';
import { Body, Button, ErrorText, Heading } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function Agreement() {
  const { agreement, refreshProfile } = useSession();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!agreement) return null;

  async function accept(version: number) {
    setBusy(true);
    setError(null);
    try {
      await acceptAgreement(supabase, version);
    } catch (e) {
      setError(plainError(e, 'Could not save that. Check your connection and try again.'));
      setAgreed(false);
    }
    // Also after a failure: a newer version may be out, and this loads it.
    await refreshProfile();
    setBusy(false);
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView contentContainerStyle={styles.page}>
        <Heading>{agreement.title}</Heading>
        <Body muted>Please read this before we store anything for you.</Body>
        <View style={styles.card}>
          <LegalText document={agreement} />
        </View>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: agreed }}
          onPress={() => setAgreed(!agreed)}
          style={styles.check}
        >
          <View style={[styles.box, agreed && styles.boxOn]}>
            {agreed && <Text style={styles.tick}>✓</Text>}
          </View>
          <Text style={styles.checkText}>I have read this agreement and I accept it</Text>
        </Pressable>
        {error && <ErrorText>{error}</ErrorText>}
        <Button
          label="Accept and continue"
          busy={busy}
          onPress={() =>
            agreed ? void accept(agreement.version) : setError('Tick the box to accept first.')
          }
        />
        <Button
          label="Read the privacy policy"
          variant="secondary"
          onPress={() => router.push({ pathname: '/legal', params: { kind: 'privacy' } })}
        />
        <Button label="Sign out" variant="secondary" onPress={() => void supabase.auth.signOut()} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 24, gap: 20, maxWidth: 560, width: '100%', alignSelf: 'center' },
  card: {
    backgroundColor: colors.white,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
  },
  check: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  box: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: colors.ink },
  tick: { color: colors.white, fontSize: 18, fontWeight: '700' },
  checkText: { flex: 1, fontFamily: type.semibold, fontSize: 16, color: colors.ink },
});
