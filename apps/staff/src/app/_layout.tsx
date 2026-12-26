import { Sentry } from '@/lib/sentry';
import { serverConfigured } from '@/lib/supabase';
import { mustDoSecondStep } from '@storage/api';
import { colors } from '@storage/ui';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Text, View } from 'react-native';
import { LoadingScreen } from '@/components/loading-screen';
import { FeedbackProvider } from '@/lib/feedback';
import { QueueProvider } from '@/lib/queue';
import { SessionProvider, useSession } from '@/lib/session';

function RootStack() {
  const { loading, session, secondStep } = useSession();
  const open = !!session && !(secondStep && mustDoSecondStep(secondStep));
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
      {/* List every screen here. One that is left out stays open to anyone, and is shown when the rest close. */}
      <Stack.Protected guard={open}>
        <Stack.Screen name="index" />
        <Stack.Screen name="add" options={{ gestureEnabled: false }} />
        <Stack.Screen name="intake/index" />
        <Stack.Screen name="intake/new-customer" />
        <Stack.Screen name="intake/session" options={{ gestureEnabled: false }} />
        <Stack.Screen name="label-place" />
        <Stack.Screen name="lookup" />
        <Stack.Screen name="thing" />
        <Stack.Screen name="queue" />
        <Stack.Screen name="pickups/index" />
        <Stack.Screen name="pickups/[id]" />
        <Stack.Screen name="pickups/label" />
        <Stack.Screen name="pickups/photo" />
        <Stack.Screen name="pickups/thing" />
        <Stack.Screen name="pickups/sign-off" />
        <Stack.Screen name="receive" />
        <Stack.Screen name="pick" />
        <Stack.Screen name="pick-item" />
        <Stack.Screen name="handover" />
        <Stack.Screen name="account/index" />
        <Stack.Screen name="account/details" />
        <Stack.Screen name="account/work" />
        <Stack.Screen name="account/pay" />
      </Stack.Protected>
      <Stack.Protected guard={!!session}>
        <Stack.Screen name="second-step" />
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

function Loading() {
  const { loading } = useSession();
  return <LoadingScreen ready={!loading} />;
}

function RootLayout() {
  if (!serverConfigured) return <NotConfigured />;
  return (
    <SessionProvider>
      <FeedbackProvider>
        <QueueProvider>
          <StatusBar style="dark" />
          <RootStack />
          <Loading />
        </QueueProvider>
      </FeedbackProvider>
    </SessionProvider>
  );
}

export default Sentry.wrap(RootLayout);
