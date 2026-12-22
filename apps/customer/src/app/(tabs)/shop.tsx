// Shop: what other customers have for sale. Their own things are under Stuff.
import {
  listingPhotoUrl,
  listOthersForSale,
  listStorefrontCities,
  type StorefrontItem,
} from '@storage/api';
import { formatCents } from '@storage/core';
import { colors, radii, statusColors, touch } from '@storage/ui';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ThingCard } from '@/components/thing-card';
import { type } from '@/lib/fonts';
import { useSession } from '@/lib/session';
import { serverUrl, supabase } from '@/lib/supabase';

export default function Shop() {
  const userId = useSession().session?.user.id;
  const [items, setItems] = useState<StorefrontItem[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [city, setCity] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const latest = useRef(0);

  const load = useCallback(async () => {
    if (!userId) return;
    const turn = ++latest.current;
    setLoading(true);
    try {
      const open = await listStorefrontCities(supabase);
      // A city that just sold out shows everything again.
      const at = city && open.includes(city) ? city : undefined;
      const next = await listOthersForSale(supabase, userId, at);
      if (turn !== latest.current) return;
      setCities(open);
      setItems(next);
      setError(undefined);
      if (at !== city) setCity(at);
    } catch {
      if (turn === latest.current) setError('Could not load the shop. Pull down to try again.');
    } finally {
      if (turn === latest.current) setLoading(false);
    }
  }, [userId, city]);
  // On opening, on coming back from a thing, and when another city is chosen.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const several = cities.length > 1;
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.paper }}>
      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        numColumns={2}
        columnWrapperStyle={{ gap: 12 }}
        contentContainerStyle={{ padding: 20, gap: 12 }}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => void load()}
            tintColor={colors.green}
          />
        }
        ListHeaderComponent={
          <View style={{ marginBottom: 4, gap: 6 }}>
            <Text accessibilityRole="header" style={styles.h1}>
              Shop
            </Text>
            <Text style={styles.lede}>
              Things other customers are selling. Pay here, then collect it from us.
            </Text>
            {several && (
              <View style={styles.cities}>
                {[undefined, ...cities].map((c) => {
                  const on = c === city;
                  return (
                    <Pressable
                      key={c ?? 'all'}
                      accessibilityRole="button"
                      aria-pressed={on}
                      onPress={() => setCity(c)}
                      style={[styles.city, on && styles.cityOn]}
                    >
                      <Text style={[styles.cityText, on && { color: colors.white }]}>
                        {c ?? 'All cities'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
            {error && (
              <Text style={styles.error} accessibilityRole="alert">
                {error}
              </Text>
            )}
          </View>
        }
        ListEmptyComponent={
          !loading && !error ? (
            <Text style={styles.empty}>
              Nothing from other customers right now. Look again soon.
            </Text>
          ) : undefined
        }
        renderItem={({ item }) => (
          <ThingCard
            name={item.title}
            meta={formatCents(item.price)}
            note={several && item.pickup_city ? `Collect in ${item.pickup_city}` : undefined}
            photo={item.photos[0] ? listingPhotoUrl(serverUrl, item.photos[0]) : undefined}
            fg={statusColors.for_sale.fg}
            bg={statusColors.for_sale.bg}
            onPress={() => router.push({ pathname: '/shop/[id]', params: { id: item.id } })}
          />
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  h1: { fontFamily: type.heading, fontSize: 32, lineHeight: 36, color: colors.ink },
  lede: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  cities: { marginTop: 8, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  city: {
    minHeight: touch.min,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: radii.pill,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  cityOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  cityText: { fontFamily: type.semibold, fontSize: 14, color: colors.ink },
  error: { marginTop: 6, fontFamily: type.body, fontSize: 14, color: colors.danger },
  empty: {
    marginVertical: 32,
    textAlign: 'center',
    fontFamily: type.body,
    fontSize: 14,
    color: colors.muted,
  },
});
