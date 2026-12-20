import { ROLE_LABELS, isStaffRole, roleSchema } from '@storage/core';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, Heading, Screen } from '@/components/primitives';
import { SyncBanner } from '@/components/sync-banner';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function Home() {
  const { profile, session } = useSession();
  const parsed = profile ? roleSchema.safeParse(profile.role) : null;
  const role = parsed?.success ? parsed.data : null;
  const canIntake = role === 'staff' || role === 'admin';
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Screen>
        <Heading>Storage.ai Staff</Heading>
        <Body muted>
          {profile?.full_name ?? session?.user.email} · {role ? ROLE_LABELS[role] : '…'}
        </Body>
        {role && !isStaffRole(role) && (
          <Body>
            This app is for the Storage.ai team. Use the Storage.ai app to see your things.
          </Body>
        )}
        {canIntake && (
          <>
            <SyncBanner />
            <Button label="Start intake" variant="go" onPress={() => router.push('/intake')} />
            <Button label="Look up a label" onPress={() => router.push('/lookup')} />
          </>
        )}
        <Button label="Sign out" variant="secondary" onPress={() => void supabase.auth.signOut()} />
      </Screen>
    </SafeAreaView>
  );
}
