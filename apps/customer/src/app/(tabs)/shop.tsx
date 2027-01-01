// Shop: everything for sale. Their own things have a label, and they cannot buy those.
import {
  listingPhotoUrl,
  searchShop,
  shippingText,
  whichAreMine,
  type ShopResults,
  type StorefrontItem,
} from '@storage/api';
import {
  conditionInfo,
  EVERYTHING,
  filterCount,
  formatCents,
  type ShopFilters,
} from '@storage/core';
import { statusColorsOf } from '@storage/ui';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useShowPhotos } from '@/components/photo-viewer';
import { ScreenTitle } from '@/components/screen-title';
import { SlidingScreen } from '@/components/slide-away';
import { SearchField } from '@/components/search-field';
import { Pill, ShopFilterSheet } from '@/components/shop-filters';
import { ThingCard } from '@/components/thing-card';
import { type } from '@/lib/fonts';
import { useSession } from '@/lib/session';
import { shopPhotos } from '@/lib/shop-photos';
import { serverUrl, supabase } from '@/lib/supabase';
import { themedStyles, useColors } from '@/lib/theme';

const PAGE = 24;
const open = (id: string) => router.push({ pathname: '/shop/[id]', params: { id } });
/** The most the shop gives at once. */
const MOST = 96;

export default function Shop() {
  const colors = useColors();
  const styles = useStyles();
  const userId = useSession().session?.user.id;
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(EVERYTHING);
  const [found, setFound] = useState<ShopResults>();
  const [items, setItems] = useState<StorefrontItem[]>([]);
  const [mine, setMine] = useState<ReadonlySet<string>>(new Set());
  const [more, setMore] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const latest = useRef(0);
  /** Which search is on the screen, and how many pages of it. */
  const shown = useRef<{ filters?: ShopFilters; pages: number }>({ pages: 0 });
  const adding = useRef(false);

  // Wait for a pause in the typing.
  useEffect(() => {
    const q = query.trim().slice(0, 100);
    const wait = setTimeout(() => setFilters((f) => (f.q === q ? f : { ...f, q })), 300);
    return () => clearTimeout(wait);
  }, [query]);

  const load = useCallback(async () => {
    if (!userId) return;
    const turn = ++latest.current;
    adding.current = false;
    setLoading(true);
    // Coming back from a thing keeps as many on the list, so that the place in it is not lost.
    const pages =
      shown.current.filters === filters
        ? Math.min(Math.max(shown.current.pages, 1), MOST / PAGE)
        : 1;
    try {
      const next = await searchShop(supabase, { ...filters, page: 1 }, { pageSize: pages * PAGE });
      const own = await whichAreMine(
        supabase,
        userId,
        next.items.map((i) => i.id),
      );
      if (turn !== latest.current) return;
      setMine(own);
      shown.current = { filters, pages };
      setFound(next);
      setMore(pages * PAGE < next.total);
      setItems(next.items);
      setError(undefined);
    } catch {
      if (turn === latest.current) setError('Could not load the shop. Pull down to try again.');
    } finally {
      if (turn === latest.current) setLoading(false);
    }
  }, [userId, filters]);
  // On opening, on coming back from a thing, and when the search changes.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function loadMore() {
    if (!userId || !more || loading || adding.current || shown.current.filters !== filters) return;
    adding.current = true;
    const turn = latest.current;
    const page = shown.current.pages + 1;
    try {
      const next = await searchShop(supabase, { ...filters, page }, { pageSize: PAGE });
      const own = await whichAreMine(
        supabase,
        userId,
        next.items.map((i) => i.id),
      );
      if (turn !== latest.current) return;
      setMine((all) => new Set([...all, ...own]));
      shown.current = { filters, pages: page };
      setFound(next);
      setMore(page * PAGE < next.total);
      // Something sold or added since moves things between pages: never show one twice.
      setItems((all) => {
        const have = new Set(all.map((i) => i.id));
        return [...all, ...next.items.filter((i) => !have.has(i.id))];
      });
    } catch {
      // Scrolling on tries again.
    } finally {
      if (turn === latest.current) adding.current = false;
    }
  }

  const showPhotos = useShowPhotos();
  const look = useCallback(
    (id: string) => {
      const item = items.find((i) => i.id === id);
      if (!item) return;
      showPhotos({
        title: item.title,
        photos: shopPhotos(item),
        action: { label: 'See details', onPress: () => open(id) },
      });
    },
    [items, showPhotos],
  );

  const several = (found?.cities.length ?? 0) > 1;
  const count = filterCount(filters) + (filters.category ? 1 : 0);
  const narrowed = count > 0;
  return (
    <SlidingScreen header={<ScreenTitle>Shop</ScreenTitle>}>
      {({ top, bottom, scroll }) => (
        <>
          <Animated.FlatList
            {...scroll}
            data={items}
            keyExtractor={(i) => i.id}
            numColumns={2}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            columnWrapperStyle={{ gap: 12 }}
            contentContainerStyle={{
              paddingTop: top,
              paddingHorizontal: 20,
              paddingBottom: bottom + 20,
              gap: 12,
            }}
            onEndReached={() => void loadMore()}
            onEndReachedThreshold={1}
            refreshControl={
              <RefreshControl
                refreshing={loading}
                progressViewOffset={top}
                onRefresh={() => void load()}
                tintColor={colors.green}
              />
            }
            ListHeaderComponent={
              <View style={{ marginBottom: 4, gap: 10 }}>
                <Text style={styles.lede}>
                  Things people are selling. Pay here, then collect it from us or have its owner
                  send it.
                </Text>
                <SearchField label="Search the shop" value={query} onChange={setQuery} />
                {!!found && (found.categories.length > 1 || filters.category) && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    style={styles.bleed}
                    contentContainerStyle={styles.categories}
                  >
                    {found.categories.map((c) => (
                      <Pill
                        key={c.slug}
                        label={c.name}
                        on={filters.category === c.slug}
                        onPress={() =>
                          setFilters((f) => ({
                            ...f,
                            category: f.category === c.slug ? undefined : c.slug,
                          }))
                        }
                      />
                    ))}
                  </ScrollView>
                )}
                <View style={styles.bar}>
                  <Text role="status" style={[styles.lede, { flex: 1 }]}>
                    {found && found.total > 0
                      ? `${found.close ? 'No exact match. Close: ' : ''}${found.total === 1 ? '1 thing' : `${found.total} things`}`
                      : ''}
                  </Text>
                  <Pill
                    label={count > 0 ? `Filters (${count})` : 'Filters'}
                    on={count > 0}
                    onPress={() => setChoosing(true)}
                  />
                </View>
                {error && (
                  <Text style={styles.error} accessibilityRole="alert">
                    {error}
                  </Text>
                )}
              </View>
            }
            ListEmptyComponent={
              !loading && !error ? (
                <View style={{ marginVertical: 32, gap: 14, alignItems: 'center' }}>
                  <Text style={styles.empty}>
                    {narrowed
                      ? 'Nothing fits all of that.'
                      : filters.q
                        ? 'We don’t have that right now. Try fewer or simpler words.'
                        : 'Nothing for sale right now. Look again soon.'}
                  </Text>
                  {narrowed && (
                    <Pill
                      label="Clear all filters"
                      on={false}
                      onPress={() => setFilters({ ...EVERYTHING, q: filters.q })}
                    />
                  )}
                </View>
              ) : undefined
            }
            ListFooterComponent={
              more ? (
                <ActivityIndicator color={colors.green} style={{ marginVertical: 20 }} />
              ) : undefined
            }
            renderItem={({ item }) => (
              <ThingCard
                id={item.id}
                name={item.title}
                chip={mine.has(item.id) ? 'Yours' : undefined}
                meta={`${formatCents(item.price)} · ${conditionInfo(item.condition).label}`}
                note={
                  item.shipping_cents != null
                    ? shippingText(item.shipping_cents)
                    : several && item.pickup_city
                      ? `Collect in ${item.pickup_city}`
                      : undefined
                }
                photo={
                  item.small_photos[0]
                    ? { url: listingPhotoUrl(serverUrl, item.small_photos[0]) }
                    : undefined
                }
                fg={statusColorsOf(colors).for_sale.fg}
                bg={statusColorsOf(colors).for_sale.bg}
                photoCount={item.photos.length}
                onOpen={open}
                onPhotos={look}
              />
            )}
          />
          {choosing && (
            <ShopFilterSheet
              filters={filters}
              choices={found}
              onClose={() => setChoosing(false)}
              onApply={(next) => {
                setChoosing(false);
                setFilters(next);
              }}
            />
          )}
        </>
      )}
    </SlidingScreen>
  );
}

const useStyles = themedStyles((colors) => ({
  lede: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  // Runs to the edges of the screen, to show that there is more.
  bleed: { marginHorizontal: -20 },
  categories: { gap: 8, paddingHorizontal: 20 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  error: { fontFamily: type.body, fontSize: 14, color: colors.danger },
  empty: { textAlign: 'center', fontFamily: type.body, fontSize: 14, color: colors.muted },
}));
