// Bins to bring to a customer's door, from today on. Staff see all of them, a driver their own.
import { binNames, getDeliveryStops, type DeliveryStop } from '@storage/api';
import { dayName } from '@storage/core';
import { radii, touch } from '@storage/ui';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, ErrorText, Heading, Screen } from '@/components/primitives';
import { today } from '@/lib/stops';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';

function progress(stop: DeliveryStop): string {
  if (stop.status === 'delivered') return 'Delivered';
  const loaded = stop.bins.filter((b) => b.loaded).length;
  return loaded === 0 ? 'To do' : `${loaded} of ${stop.bins.length} in the van`;
}

export default function Deliveries() {
  const colors = useColors();
  const [stops, setStops] = useState<DeliveryStop[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setStops(await getDeliveryStops(supabase, today()));
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      const t = setTimeout(() => void reload(), 0);
      return () => clearTimeout(t);
    }, [reload]),
  );

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Screen>
        <Heading>Deliveries</Heading>
        {failed && <ErrorText>No signal. Pull down to try again.</ErrorText>}
        <FlatList
          data={stops}
          keyExtractor={(s) => s.id}
          contentContainerStyle={{ gap: 12 }}
          refreshing={loading}
          onRefresh={() => void reload()}
          ListEmptyComponent={
            !loading && !failed ? <Body muted>No deliveries for you.</Body> : undefined
          }
          renderItem={({ item: stop }) => (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/deliveries/[id]', params: { id: stop.id } })}
              style={{
                minHeight: touch.staff,
                padding: 16,
                borderRadius: radii.md,
                backgroundColor: colors.white,
                borderWidth: 2,
                borderColor: stop.status === 'delivered' ? colors.green : colors.border,
                gap: 4,
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: '700', color: colors.ink }}>
                {stop.delivery_date === today() ? 'Today' : dayName(stop.delivery_date)}
              </Text>
              <Text style={{ fontSize: 20, fontWeight: '700', color: colors.ink }}>
                {stop.customer_name ?? 'Customer'}
              </Text>
              <Text style={{ fontSize: 16, color: colors.ink }}>{stop.address}</Text>
              <Text style={{ fontSize: 15, color: colors.muted }}>
                {binNames(stop.bins)} · {progress(stop)}
              </Text>
            </Pressable>
          )}
        />
        <Button label="Back" variant="secondary" onPress={() => router.back()} />
      </Screen>
    </SafeAreaView>
  );
}
