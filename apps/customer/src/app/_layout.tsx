import { Sentry } from '@/lib/sentry';
import { serverConfigured } from '@/lib/supabase';

import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { ActivityIndicator, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { fontAssets } from '@/lib/fonts';
import { LoadingScreen } from '@/components/loading-screen';
import { usePushNotifications } from '@/lib/push';
import { SessionProvider, useSession } from '@/lib/session';
import { TeamsProvider } from '@/lib/teams';
import { ThemeProvider, useColors } from '@/lib/theme';
import { useWatch } from '@/lib/watch';

function RootStack() {
  const colors = useColors();
  const { loading, session, profile } = useSession();
  const needsWelcome = !!session && !!profile && !profile.onboarded_at;
  usePushNotifications(!!session);
  useWatch(loading ? undefined : (session?.user.id ?? null));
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
      <Stack.Protected guard={!!session && !needsWelcome}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="item/[id]" options={{ presentation: 'modal' }} />
        <Stack.Screen name="shop/[id]" options={{ presentation: 'modal' }} />
        <Stack.Screen name="sell-myself/[id]" />
        <Stack.Screen name="sorting" />
        <Stack.Screen name="places/[id]" />
        <Stack.Screen name="places/add-things" />
        <Stack.Screen name="places/to-do" />
        <Stack.Screen name="places/scan" />
        <Stack.Screen name="places/map" />
        <Stack.Screen name="places/host" />
        <Stack.Screen name="host-storage/index" />
        <Stack.Screen name="host-storage/find" />
        <Stack.Screen name="host-storage/problems" />
        <Stack.Screen name="edit-account" options={{ presentation: 'modal' }} />
        <Stack.Screen name="book-pickup" />
        <Stack.Screen name="drop-off" />
        <Stack.Screen name="retrieve" />
        <Stack.Screen name="insurance" />
        <Stack.Screen name="delivery" options={{ presentation: 'modal' }} />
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
  const colors = useColors();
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
  if (!serverConfigured)
    return (
      <ThemeProvider>
        <NotConfigured />
      </ThemeProvider>
    );
  return (
    <ThemeProvider>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SessionProvider>
          <TeamsProvider>{fontsLoaded && <RootStack />}</TeamsProvider>
          <Loading fontsLoaded={fontsLoaded} />
        </SessionProvider>
      </GestureHandlerRootView>
    </ThemeProvider>
  );
}

export default Sentry.wrap(RootLayout);
