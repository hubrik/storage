import { ROLE_LABELS, isStaffRole, roleSchema } from '@storage/core';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, Heading, Screen } from '@/components/primitives';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function Home() {
  const { profile, session } = useSession();
  const parsed = profile ? roleSchema.safeParse(profile.role) : null;
  const role = parsed?.success ? parsed.data : null;
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Screen>
        <Heading>Staff</Heading>
        <Body>Signed in as {profile?.full_name ?? session?.user.email}</Body>
        <Body muted>Role: {role ? ROLE_LABELS[role] : 'loading…'}</Body>
        {role && !isStaffRole(role) && (
          <Body>
            This app is for the Storage.ai team. Use the Storage.ai app to see your things.
          </Body>
        )}
        <Button label="Sign out" variant="secondary" onPress={() => void supabase.auth.signOut()} />
      </Screen>
    </SafeAreaView>
  );
}
