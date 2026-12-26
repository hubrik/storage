import { Sentry } from '@/lib/sentry';
import { serverConfigured } from '@/lib/supabase';
import { colors } from '@storage/ui';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Text, View } from 'react-native';
import { fontAssets } from '@/lib/fonts';
import { LoadingScreen } from '@/components/loading-screen';
import { usePushNotifications } from '@/lib/push';
import { SessionProvider, useSession } from '@/lib/session';
import { TeamsProvider } from '@/lib/teams';

function RootStack() {
  const { loading, session, profile, agreement } = useSession();
  const needsWelcome = !!session && !!profile && !profile.onboarded_at;
  const needsAgreement = !!session && !needsWelcome && !!agreement;
  usePushNotifications(!!session);
  if (loading) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.paper,
        }}
      >
        <ActivityIndicator color={colors.green} />
      </View>
    );
  }
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.paper } }}>
      <Stack.Protected guard={needsWelcome}>
        <Stack.Screen name="welcome" />
      </Stack.Protected>
      <Stack.Protected guard={needsAgreement}>
        <Stack.Screen name="agreement" />
      </Stack.Protected>
      <Stack.Protected guard={!!session && !needsWelcome && !needsAgreement}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="item/[id]" options={{ presentation: 'modal' }} />
        <Stack.Screen name="shop/[id]" options={{ presentation: 'modal' }} />
        <Stack.Screen name="sorting" />
        <Stack.Screen name="places/index" />
        <Stack.Screen name="places/[id]" />
        <Stack.Screen name="places/add" />
        <Stack.Screen name="places/add-things" />
        <Stack.Screen name="places/needs-label" />
        <Stack.Screen name="places/scan" />
        <Stack.Screen name="places/map" />
        <Stack.Screen name="edit-account" options={{ presentation: 'modal' }} />
        <Stack.Screen name="team" options={{ presentation: 'modal' }} />
        <Stack.Screen name="feedback" options={{ presentation: 'modal' }} />
        <Stack.Screen name="delete-account" options={{ presentation: 'modal' }} />
      </Stack.Protected>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}

function NotConfigured() {
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 32, backgroundColor: colors.paper }}>
      <Text
        accessibilityRole="header"
        style={{ fontSize: 24, fontWeight: '700', color: colors.ink, marginBottom: 12 }}
      >
        This test build is not connected yet
      </Text>
      <Text style={{ fontSize: 17, color: colors.ink }}>
        It was built without a server address. Ask the STOR.IST team for a newer build.
      </Text>
    </View>
  );
}

function Loading({ fontsLoaded }: { fontsLoaded: boolean }) {
  const { loading } = useSession();
  return <LoadingScreen ready={fontsLoaded && !loading} />;
}

function RootLayout() {
  const [fontsLoaded] = useFonts(fontAssets);
  if (!serverConfigured) return <NotConfigured />;
  return (
    <SessionProvider>
      <StatusBar style="dark" />
      <TeamsProvider>{fontsLoaded && <RootStack />}</TeamsProvider>
      <Loading fontsLoaded={fontsLoaded} />
    </SessionProvider>
  );
}

export default Sentry.wrap(RootLayout);
