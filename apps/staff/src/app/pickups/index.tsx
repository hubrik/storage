// The driver's day: each stop, and how far along it is.
import { pickupWhen } from '@storage/api';
import { radii, touch } from '@storage/ui';
import { router } from 'expo-router';
import { FlatList, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, Heading, Screen } from '@/components/primitives';
import { SyncBanner } from '@/components/sync-banner';
import { useStops } from '@/lib/stops';
import { useColors } from '@/lib/theme';

export default function TodaysPickups() {
  const colors = useColors();
  const { stops, loading, offline, reload } = useStops();
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Screen>
        <Heading>Today&apos;s pickups and drop-offs</Heading>
        <SyncBanner />
        {offline && <Body muted>No signal: showing the list from earlier.</Body>}
        <FlatList
          data={stops}
          keyExtractor={(s) => s.id}
          contentContainerStyle={{ gap: 12 }}
          refreshing={loading}
          onRefresh={() => void reload()}
          ListEmptyComponent={!loading ? <Body muted>Nothing for you today.</Body> : undefined}
          renderItem={({ item: stop }) => (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/pickups/[id]', params: { id: stop.id } })}
              style={{
                minHeight: touch.staff,
                padding: 16,
                borderRadius: radii.md,
                backgroundColor: colors.white,
                borderWidth: 2,
                borderColor: stop.signedOff ? colors.green : colors.border,
                gap: 4,
              }}
            >
              <Text style={{ fontSize: 20, fontWeight: '700', color: colors.ink }}>
                {stop.customer?.full_name ?? 'Customer'}
              </Text>
              <Text style={{ fontSize: 16, color: colors.ink }}>
                {stop.window ? `Drop-off, ${pickupWhen(stop)}` : stop.address}
              </Text>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 15, color: colors.muted }}>
                  {stop.scanned} of {stop.things.length} scanned
                </Text>
                <Text
                  style={{
                    fontSize: 15,
                    fontWeight: '700',
                    color: stop.signedOff ? colors.green : colors.muted,
                  }}
                >
                  {stop.signedOff ? 'Signed off' : 'To do'}
                </Text>
              </View>
            </Pressable>
          )}
        />
        <Button label="Back" variant="secondary" onPress={() => router.back()} />
      </Screen>
    </SafeAreaView>
  );
}
