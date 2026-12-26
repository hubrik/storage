// Account: who they are, feedback, the agreement, and leaving.

import { router } from 'expo-router';
import { ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LegalButton } from '@/components/legal-button';
import { Body, Button, Screen } from '@/components/primitives';
import { ScreenTitle } from '@/components/screen-title';
import { type } from '@/lib/fonts';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { themedStyles, useColors } from '@/lib/theme';

export default function Account() {
  const colors = useColors();
  const styles = useStyles();
  const { profile, session } = useSession();
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView>
        <Screen>
          <ScreenTitle>Account</ScreenTitle>
          <Text style={styles.name}>{profile?.full_name ?? 'You'}</Text>
          <Body muted>{profile?.email ?? session?.user.email}</Body>
          {profile?.phone && <Body muted>{profile.phone}</Body>}
          <Button
            label="Edit name, phone and emails"
            variant="secondary"
            onPress={() => router.push('/edit-account')}
          />
          <Button label="Your team" variant="secondary" onPress={() => router.push('/team')} />
          <Body muted>
            We send a notification when something arrives, sells or is ready to collect. Your bill
            comes by email too.
          </Body>
          <Button
            label="Send us feedback"
            variant="secondary"
            onPress={() => router.push({ pathname: '/feedback', params: { from: 'Account' } })}
          />
          <LegalButton kind="agreement" label="Storage agreement" />
          <LegalButton kind="privacy" label="Privacy policy" />
          <Button
            label="Sign out"
            variant="secondary"
            onPress={() => void supabase.auth.signOut()}
          />
          <Button
            label="Delete my account"
            variant="secondary"
            onPress={() => router.push('/delete-account')}
          />
        </Screen>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = themedStyles((colors) => ({
  name: { fontFamily: type.semibold, fontSize: 17, color: colors.ink },
}));
