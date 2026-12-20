import { Sentry } from '@/lib/sentry';
import { colors } from '@storage/ui';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';
import { FeedbackProvider } from '@/lib/feedback';
import { QueueProvider } from '@/lib/queue';
import { SessionProvider, useSession } from '@/lib/session';

function RootStack() {
  const { loading, session } = useSession();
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
      <Stack.Protected guard={!!session}>
        <Stack.Screen name="index" />
        <Stack.Screen name="intake/index" />
        <Stack.Screen name="intake/new-customer" />
        <Stack.Screen name="intake/session" options={{ gestureEnabled: false }} />
        <Stack.Screen name="lookup" />
        <Stack.Screen name="queue" />
        <Stack.Screen name="pickups/index" />
        <Stack.Screen name="pickups/[id]" />
        <Stack.Screen name="pickups/label" />
        <Stack.Screen name="pickups/sign-off" />
        <Stack.Screen name="receive" />
        <Stack.Screen name="pick" />
        <Stack.Screen name="pick-item" />
        <Stack.Screen name="handover" />
      </Stack.Protected>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}

function RootLayout() {
  return (
    <SessionProvider>
      <FeedbackProvider>
        <QueueProvider>
          <StatusBar style="dark" />
          <RootStack />
        </QueueProvider>
      </FeedbackProvider>
    </SessionProvider>
  );
}

export default Sentry.wrap(RootLayout);
