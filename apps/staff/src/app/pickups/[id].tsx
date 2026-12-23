// One stop: the customer's things, one tap each to label and scan, then sign-off.
import { colors, radii, touch } from '@storage/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, Heading, Screen } from '@/components/primitives';
import { useStops } from '@/lib/stops';

export default function StopScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { stops, loading } = useStops();
  const stop = stops.find((s) => s.id === id);

  if (!stop) {
    return (
      <SafeAreaView style={{ flex: 1 }}>
        <Screen>
          <Body muted>{loading ? 'Loading…' : 'This pickup is not on your list.'}</Body>
          <Button label="Back" variant="secondary" onPress={() => router.back()} />
        </Screen>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
        <Heading>{stop.customer?.full_name ?? 'Customer'}</Heading>
        <Body>{stop.address}</Body>
        {stop.notes && <Body muted>{stop.notes}</Body>}
        {stop.customer?.phone && (
          <Button
            label={`Call ${stop.customer.phone}`}
            variant="secondary"
            onPress={() => void Linking.openURL(`tel:${stop.customer?.phone}`)}
          />
        )}
        {!stop.signedOff && (
          <Button
            label="Photograph it all"
            variant="go"
            onPress={() =>
              router.push({ pathname: '/pickups/photo', params: { pickupId: stop.id } })
            }
          />
        )}
        <Text style={{ fontSize: 15, fontWeight: '700', color: colors.muted, marginTop: 8 }}>
          {stop.scanned} OF {stop.things.length} SCANNED
        </Text>
        {stop.things.map((thing) => (
          <Pressable
            key={thing.id}
            accessibilityRole="button"
            accessibilityLabel={`${thing.title}${thing.scanned ? ', scanned' : ', label and scan'}`}
            disabled={thing.scanned || stop.signedOff}
            onPress={() =>
              router.push({
                pathname: '/pickups/label',
                params: { pickupId: stop.id, itemId: thing.id, title: thing.title },
              })
            }
            style={{
              minHeight: touch.staff,
              paddingHorizontal: 16,
              paddingVertical: 12,
              borderRadius: radii.md,
              backgroundColor: thing.scanned ? colors.greenTint : colors.white,
              borderWidth: 2,
              borderColor: thing.scanned ? colors.green : colors.border,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 19, fontWeight: '700', color: colors.ink }}>
                {thing.title}
              </Text>
              {thing.size && (
                <Text style={{ fontSize: 15, color: colors.muted }}>{thing.size}</Text>
              )}
            </View>
            <Text
              style={{
                fontSize: 16,
                fontWeight: '700',
                color: thing.scanned ? colors.green : colors.ink,
              }}
            >
              {thing.scanned ? `✓ ${thing.label ?? ''}` : 'Label it'}
            </Text>
          </Pressable>
        ))}
        {!stop.signedOff && (
          <>
            <Button
              label="Add a thing not on the list"
              variant="secondary"
              onPress={() =>
                router.push({
                  pathname: '/pickups/label',
                  params: { pickupId: stop.id, isNew: '1' },
                })
              }
            />
            <Button
              label={
                stop.scanned > 0 ? `Customer sign-off: ${stop.scanned} things` : 'Scan things first'
              }
              variant="go"
              onPress={() => {
                if (stop.scanned > 0)
                  router.push({ pathname: '/pickups/sign-off', params: { pickupId: stop.id } });
              }}
            />
          </>
        )}
        {stop.signedOff && (
          <Body>
            Signed off{stop.signed_off_name ? ` by ${stop.signed_off_name}` : ''}. Take it all to
            storage.
          </Body>
        )}
        <Button label="All pickups" variant="secondary" onPress={() => router.back()} />
      </ScrollView>
    </SafeAreaView>
  );
}
