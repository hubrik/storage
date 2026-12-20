import { colors } from '@storage/ui';
import { ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, Heading, Screen } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function Account() {
  const { profile, session } = useSession();
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView>
        <Screen>
          <Heading>Account</Heading>
          <Text style={{ fontFamily: type.semibold, fontSize: 17, color: colors.ink }}>
            {profile?.full_name ?? 'You'}
          </Text>
          <Body muted>{profile?.email ?? session?.user.email}</Body>
          {profile?.phone && <Body muted>{profile.phone}</Body>}
          <Body muted>
            We send a notification when something arrives, sells or is ready to collect.
          </Body>
          <Button
            label="Sign out"
            variant="secondary"
            onPress={() => void supabase.auth.signOut()}
          />
        </Screen>
      </ScrollView>
    </SafeAreaView>
  );
}
