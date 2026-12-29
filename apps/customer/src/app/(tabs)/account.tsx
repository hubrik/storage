// Account: who they are, feedback, the agreement, and leaving.

import { router } from 'expo-router';
import { Text } from 'react-native';
import Animated from 'react-native-reanimated';
import { AiSetting } from '@/components/ai-help';
import { LegalButton } from '@/components/legal-button';
import { Body, Button } from '@/components/primitives';
import { ScreenTitle } from '@/components/screen-title';
import { SlidingScreen } from '@/components/slide-away';
import { type } from '@/lib/fonts';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { themedStyles } from '@/lib/theme';

export default function Account() {
  const styles = useStyles();
  const { profile, session } = useSession();
  return (
    <SlidingScreen header={<ScreenTitle>Account</ScreenTitle>}>
      {({ top, bottom, scroll }) => (
        <Animated.ScrollView
          {...scroll}
          contentContainerStyle={{
            paddingTop: top + 4,
            paddingHorizontal: 20,
            paddingBottom: bottom + 20,
            gap: 16,
          }}
        >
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
          <AiSetting />
          <LegalButton kind="agreement" label="Storage agreement" customerId={profile?.id} />
          <LegalButton kind="app_terms" label="App and plan terms" customerId={profile?.id} />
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
        </Animated.ScrollView>
      )}
    </SlidingScreen>
  );
}

const useStyles = themedStyles((colors) => ({
  name: { fontFamily: type.semibold, fontSize: 17, color: colors.ink },
}));
