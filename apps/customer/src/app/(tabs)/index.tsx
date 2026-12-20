// "Your stuff": the bill and every item, grouped as in the mockup.
import type { CustomerGroup } from '@storage/core';
import { colors, radii, touch } from '@storage/ui';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BillCard } from '@/components/bill-card';
import { BoxIcon } from '@/components/item-icon';
import { type } from '@/lib/fonts';
import { GROUPS, present } from '@/lib/present';
import { useSession } from '@/lib/session';
import { itemName, useStuff } from '@/lib/stuff';

export default function YourStuff() {
  const { profile } = useSession();
  const { items, bill, photos, loading, error, reload } = useStuff();
  const [filter, setFilter] = useState<'all' | CustomerGroup>('all');

  const visible = useMemo(
    () =>
      items.filter(
        (i) => i.status !== 'returned' && (filter === 'all' || present(i).group === filter),
      ),
    [items, filter],
  );
  const count = (key: 'all' | CustomerGroup) =>
    items.filter((i) => i.status !== 'returned' && (key === 'all' || present(i).group === key))
      .length;
  const firstName = profile?.full_name?.split(' ')[0];

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.paper }}>
      <FlatList
        data={visible}
        keyExtractor={(i) => i.id}
        numColumns={2}
        columnWrapperStyle={{ gap: 12 }}
        contentContainerStyle={{ padding: 20, gap: 12 }}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => void reload()}
            tintColor={colors.green}
          />
        }
        ListHeaderComponent={
          <View style={{ marginBottom: 4 }}>
            <View style={styles.brandRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <BoxIcon size={26} color={colors.green} />
                <Text style={styles.brand}>Storage.ai</Text>
              </View>
              <Text style={styles.place}>Nelson, BC</Text>
            </View>
            {firstName && <Text style={styles.hi}>Hi {firstName},</Text>}
            <Text accessibilityRole="header" style={styles.h1}>
              Your stuff
            </Text>
            <Text style={styles.lede}>Tap anything to keep it, sell it, or bring it home.</Text>
            {bill && <BillCard bill={bill} />}
            {error && (
              <Text style={styles.error} accessibilityRole="alert">
                {error}
              </Text>
            )}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginTop: 20, marginHorizontal: -20 }}
              contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}
            >
              {GROUPS.map((g) => {
                const on = filter === g.key;
                return (
                  <Pressable
                    key={g.key}
                    accessibilityRole="button"
                    aria-pressed={on}
                    onPress={() => setFilter(g.key)}
                    style={[styles.tab, on && styles.tabOn]}
                  >
                    <Text style={[styles.tabText, on && { color: colors.white }]}>
                      {g.label} · {count(g.key)}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        }
        ListEmptyComponent={
          !loading ? <Text style={styles.empty}>Nothing here yet.</Text> : undefined
        }
        renderItem={({ item }) => {
          const p = present(item);
          const photo = item.photos[0] ? photos[item.photos[0].storage_path] : undefined;
          return (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/item/[id]', params: { id: item.id } })}
              style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
            >
              <View style={[styles.tile, { backgroundColor: p.bg }]}>
                {photo ? (
                  <Image
                    source={{ uri: photo }}
                    style={StyleSheet.absoluteFill}
                    resizeMode="cover"
                  />
                ) : (
                  <BoxIcon size={52} color={p.fg} />
                )}
                <Text style={[styles.chip, { color: p.fg }]}>{p.label}</Text>
              </View>
              <View style={{ padding: 12, paddingTop: 10 }}>
                <Text style={styles.name} numberOfLines={2}>
                  {itemName(item)}
                </Text>
                <Text style={styles.meta} numberOfLines={1}>
                  {p.meta}
                </Text>
              </View>
            </Pressable>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { fontFamily: type.heading, fontSize: 18, color: colors.ink },
  place: { fontFamily: type.body, fontSize: 12, color: colors.muted },
  hi: { marginTop: 22, fontFamily: type.body, fontSize: 14, color: colors.muted },
  h1: { marginTop: 2, fontFamily: type.heading, fontSize: 32, lineHeight: 36, color: colors.ink },
  lede: { marginTop: 6, fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  error: { marginTop: 12, fontFamily: type.body, fontSize: 14, color: colors.danger },
  tab: {
    minHeight: touch.min,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: radii.pill,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  tabOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  tabText: { fontFamily: type.semibold, fontSize: 14, color: colors.ink },
  empty: {
    marginVertical: 32,
    textAlign: 'center',
    fontFamily: type.body,
    fontSize: 14,
    color: colors.muted,
  },
  card: {
    flex: 1,
    maxWidth: '50%',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.white,
    overflow: 'hidden',
  },
  tile: { height: 112, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  chip: {
    position: 'absolute',
    top: 8,
    left: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    overflow: 'hidden',
    fontFamily: type.bold,
    fontSize: 11,
    backgroundColor: colors.white,
  },
  name: { fontFamily: type.semibold, fontSize: 14, lineHeight: 18, color: colors.ink },
  meta: { marginTop: 4, fontFamily: type.body, fontSize: 12, color: colors.muted },
});
