// "Your stuff": every item, grouped as in the mockup, with a search.
import { matchesSearch, type CustomerGroup } from '@storage/core';
import { colors, radii, touch } from '@storage/ui';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BoxIcon } from '@/components/item-icon';
import { SearchField } from '@/components/search-field';
import { ThingCard } from '@/components/thing-card';
import { type } from '@/lib/fonts';
import { GROUPS, placeName, present } from '@/lib/present';
import { useSession } from '@/lib/session';
import { itemName, useStuff } from '@/lib/stuff';

export default function YourStuff() {
  const { profile } = useSession();
  const { items, photos, loading, error, reload } = useStuff();
  const [filter, setFilter] = useState<'all' | CustomerGroup>('all');
  const [query, setQuery] = useState('');

  const found = useMemo(
    () =>
      items.filter(
        (i) =>
          i.status !== 'returned' &&
          matchesSearch(query, [itemName(i), i.description, placeName(i), present(i).label]),
      ),
    [items, query],
  );
  const visible = useMemo(
    () => found.filter((i) => filter === 'all' || present(i).group === filter),
    [found, filter],
  );
  const count = (key: 'all' | CustomerGroup) =>
    found.filter((i) => key === 'all' || present(i).group === key).length;
  const firstName = profile?.full_name?.split(' ')[0];

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.paper }}>
      <FlatList
        data={visible}
        keyExtractor={(i) => i.id}
        numColumns={2}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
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
            </View>
            {firstName && <Text style={styles.hi}>Hi {firstName},</Text>}
            <Text accessibilityRole="header" style={styles.h1}>
              Your stuff
            </Text>
            <Text style={styles.lede}>Tap anything to keep it, sell it, or bring it home.</Text>
            {error && (
              <Text style={styles.error} accessibilityRole="alert">
                {error}
              </Text>
            )}
            <View style={{ marginTop: 18 }}>
              <SearchField label="Search your stuff" value={query} onChange={setQuery} />
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={{ marginTop: 12, marginHorizontal: -20 }}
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
          !loading ? (
            <Text style={styles.empty}>
              {query.trim() ? `Nothing here matches “${query.trim()}”.` : 'Nothing here yet.'}
            </Text>
          ) : undefined
        }
        renderItem={({ item }) => {
          const p = present(item);
          const photo = item.photos[0] ? photos[item.photos[0].storage_path] : undefined;
          return (
            <ThingCard
              name={itemName(item)}
              meta={p.meta}
              chip={p.label}
              photo={photo}
              fg={p.fg}
              bg={p.bg}
              onPress={() => router.push({ pathname: '/item/[id]', params: { id: item.id } })}
            />
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { fontFamily: type.heading, fontSize: 18, color: colors.ink },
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
});
