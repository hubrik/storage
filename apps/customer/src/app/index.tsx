import { ROLE_LABELS, roleSchema } from '@storage/core';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, Heading, Screen } from '@/components/primitives';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function Home() {
  const { profile, session } = useSession();
  const role = profile ? roleSchema.safeParse(profile.role) : null;
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Screen>
        <Heading>Your stuff</Heading>
        <Body>Signed in as {profile?.full_name ?? session?.user.email}</Body>
        <Body muted>Role: {role?.success ? ROLE_LABELS[role.data] : 'loading…'}</Body>
        <Button label="Sign out" variant="secondary" onPress={() => void supabase.auth.signOut()} />
      </Screen>
    </SafeAreaView>
  );
}
