// "My stuff": everything they own, to search, filter and sort, as photos or as a list.
import {
  binNames,
  deliveryOf,
  factsOf,
  galleryPhotos,
  itemName,
  listPhoto,
  shelveStuff,
  sortLine,
  sortNews,
  smallest,
  STUFF_GROUPS,
  stuffChoices,
  stuffSummary,
  toggleStuff,
  wordsOf,
  type Category,
  type MyItem,
} from '@storage/api';
import {
  ALL_STUFF,
  countStuff,
  dayName,
  filterStuff,
  findThings,
  firstName,
  formatCents,
  searchable,
  sortStuff,
  STUFF_SORTS,
  stuffFilterCount,
  totalWorth,
  type Searchable,
  type StuffFacts,
} from '@storage/core';
import { radii, touch } from '@storage/ui';
import { router } from 'expo-router';
import { memo, useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View, type ViewProps } from 'react-native';
import Animated from 'react-native-reanimated';
import { AiQuestion } from '@/components/ai-help';
import { LineIcon } from '@/components/line-icon';
import { LinkRow } from '@/components/link-row';
import { useShowPhotos } from '@/components/photo-viewer';
import { ScreenTitle } from '@/components/screen-title';
import { SlidingScreen } from '@/components/slide-away';
import { SearchField } from '@/components/search-field';
import { NothingFound, NothingStored, StuffLoading } from '@/components/stuff-empty';
import { SortSheet, StuffFilterSheet } from '@/components/stuff-sheets';
import { SwipeAway } from '@/components/swipe-away';
import { ThingCard, ThingRow } from '@/components/thing-card';
import { Invitations, WhoseThings } from '@/components/whose-things';
import { type } from '@/lib/fonts';
import { present } from '@/lib/present';
import { usePutAway } from '@/lib/put-away';
import { linksTo, useStuff } from '@/lib/stuff';
import { useStuffPrefs, type StuffView } from '@/lib/stuff-prefs';
import { tapped } from '@/lib/tap';
import { useTeams } from '@/lib/teams';
import { themedStyles, useColors } from '@/lib/theme';

type Thing = StuffFacts & { item: MyItem; find: Searchable };

/** One line of the list: a heading, or a thing, or two side by side. */
type Row =
  { key: string; heading: string; count: number; big: boolean } | { key: string; things: Thing[] };

const Heading = memo(function Heading({
  heading,
  count,
  big,
}: {
  heading: string;
  count: number;
  big: boolean;
}) {
  const styles = useStyles();
  return (
    <Text
      accessibilityRole="header"
      aria-level={big ? 2 : 3}
      style={big ? styles.category : styles.kind}
    >
      {heading} <Text style={styles.small}>{count}</Text>
    </Text>
  );
});

const VIEWS: { key: StuffView; label: string }[] = [
  { key: 'photos', label: 'Photos' },
  { key: 'list', label: 'List' },
];

function toThing(item: MyItem, categories: Category[]): Thing {
  return { ...factsOf(item), item, find: searchable(wordsOf(item, categories)) };
}

/** "Estimated value $1,240", and what that is made of. */
function Worth({
  worth: { cents, waiting },
  mine,
  ...access
}: { worth: ReturnType<typeof totalWorth>; mine: boolean } & ViewProps) {
  const styles = useStyles();
  return (
    <View {...access} accessible style={styles.worth}>
      <View style={styles.worthLine}>
        <Text style={styles.worthLabel}>Estimated value</Text>
        <Text style={styles.worthTotal}>{formatCents(cents)}</Text>
      </View>
      <Text style={styles.small}>
        What {mine ? 'your' : 'these'} things might sell for second-hand.
        {waiting > 0 && ` ${waiting} ${waiting === 1 ? 'thing has' : 'things have'} no price yet.`}
      </Text>
    </View>
  );
}

const openThing = (id: string) => router.push({ pathname: '/item/[id]', params: { id } });

/** Another person's things start without the search and filters of the last. */
export default function Stuff() {
  const { ownerId } = useTeams().current;
  return <StuffOf key={ownerId} />;
}

function StuffOf() {
  const colors = useColors();
  const styles = useStyles();
  const { name: owner, canManage } = useTeams().current;
  const { items, photos, categories, sameWords, sorting, bins, loading, error, reload } =
    useStuff();
  const { view, sort, change } = useStuffPrefs();
  const [filters, setFilters] = useState(ALL_STUFF);
  const [query, setQuery] = useState('');
  const [sheet, setSheet] = useState<'filters' | 'sort'>();
  const [pulling, setPulling] = useState(false);

  const things = useMemo(
    () => items.filter((i) => i.status !== 'returned').map((i) => toThing(i, categories)),
    [items, categories],
  );
  const search = useMemo(() => findThings(query, things, sameWords), [query, things, sameWords]);
  const counts = useMemo(() => countStuff(search.found, filters), [search, filters]);
  const visible = useMemo(
    () => sortStuff(filterStuff(search.found, filters), sort),
    [search, filters, sort],
  );

  const columns = view === 'list' ? 1 : 2;
  const rows = useMemo((): Row[] => {
    const shelves =
      sort === 'category'
        ? shelveStuff(visible, categories)
        : [{ key: '', count: 0, things: visible }];
    return shelves.flatMap((s): Row[] => [
      ...(s.category
        ? [{ key: `category ${s.key}`, heading: s.category, count: s.count, big: true }]
        : []),
      ...(s.kind
        ? [{ key: `kind ${s.key}`, heading: s.kind, count: s.things.length, big: false }]
        : []),
      ...Array.from({ length: Math.ceil(s.things.length / columns) }, (_, i) => {
        const things = s.things.slice(i * columns, (i + 1) * columns);
        return { key: things[0]!.id, things };
      }),
    ]);
  }, [visible, sort, categories, columns]);
  // The bins on their way to the door, when a delivery is booked.
  const coming = useMemo(() => {
    const on = items.flatMap((item) => {
      const delivery = deliveryOf(item);
      return delivery && item.location ? [{ delivery, bin: item.location.name }] : [];
    });
    return (
      on[0] && {
        day: dayName(on[0].delivery.delivery_date),
        bins: [...new Set(on.map((o) => o.bin))].sort(),
      }
    );
  }, [items]);
  const worth = useMemo(() => totalWorth(things), [things]);
  const [sortingAway, putSortingAway] = usePutAway('sorting');
  const [worthAway, putWorthAway] = usePutAway('worth');
  const line = canManage && sorting && sortLine(sortNews(sorting, items));

  const words = query.trim();
  const filterCount = stuffFilterCount(filters);
  const narrowed = !!words || filterCount > 0 || filters.group !== 'all';
  const applied = useMemo(
    () =>
      stuffChoices(categories, filters).flatMap(({ part, choices }) =>
        choices
          .filter((c) => (filters[part] as string[]).includes(c.key))
          .map((c) => ({ ...c, part })),
      ),
    [categories, filters],
  );
  const list = view === 'list';

  async function refresh() {
    setPulling(true);
    await reload();
    setPulling(false);
  }

  const showPhotos = useShowPhotos();
  const look = useCallback(
    (id: string) => {
      const item = items.find((i) => i.id === id);
      if (!item) return;
      const all = galleryPhotos(item).map((p) => {
        const path = smallest(p);
        const url = photos[path];
        return { key: p.storage_path, small: url ? { url, path } : undefined };
      });
      showPhotos({
        title: itemName(item),
        photos: all,
        load: async () => {
          const urls = await linksTo(all.map((p) => p.key));
          const found = all.flatMap((p) => (urls[p.key] ? [{ ...p, url: urls[p.key] }] : []));
          if (found.length === 0) throw new Error('No links');
          return found;
        },
        action: { label: 'See details', onPress: () => openThing(id) },
      });
    },
    [items, photos, showPhotos],
  );

  const card = useCallback(
    ({ id, item }: Thing) => {
      const p = present(item, colors);
      const path = listPhoto(item);
      const url = path && photos[path];
      const Card = list ? ThingRow : ThingCard;
      return (
        <Card
          key={id}
          id={id}
          name={itemName(item)}
          meta={p.meta}
          chip={p.label}
          photo={url ? { url, path } : undefined}
          fg={p.fg}
          bg={p.bg}
          photoCount={item.photos.length}
          onOpen={openThing}
          onPhotos={look}
        />
      );
    },
    [photos, list, look, colors],
  );
  const renderItem = useCallback(
    ({ item: row }: { item: Row }) =>
      'heading' in row ? (
        <Heading heading={row.heading} count={row.count} big={row.big} />
      ) : (
        <View style={list ? undefined : styles.row}>{row.things.map(card)}</View>
      ),
    [card, list, styles],
  );

  const nothingYet = !loading && !error && things.length === 0;
  return (
    <SlidingScreen
      header={
        <>
          <ScreenTitle>{owner ? `${firstName(owner)}’s stuff` : 'My stuff'}</ScreenTitle>
          <WhoseThings />
        </>
      }
      list={view}
      bar={
        things.length > 0 && (
          <View style={styles.searchRow}>
            <View style={{ flex: 1 }}>
              <SearchField
                label={owner ? 'Search these things' : 'Search my stuff'}
                value={query}
                onChange={setQuery}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                filterCount > 0 ? `Filter my stuff, ${filterCount} on` : 'Filter my stuff'
              }
              onPress={() => setSheet('filters')}
              style={[styles.filterButton, filterCount > 0 && styles.on]}
            >
              <LineIcon name="filters" color={filterCount > 0 ? colors.white : colors.ink} />
              {filterCount > 0 && <Text style={styles.filterCount}>{filterCount}</Text>}
            </Pressable>
          </View>
        )
      }
    >
      {({ top, bottom, scroll, aboveBar }) => (
        <>
          <Animated.FlatList
            {...scroll}
            // Starts at the top again when it looks different.
            key={view}
            data={rows}
            keyExtractor={(r) => r.key}
            renderItem={renderItem}
            initialNumToRender={10}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={{
              paddingTop: top,
              paddingHorizontal: 20,
              paddingBottom: bottom + 20,
              gap: list ? 8 : 12,
            }}
            refreshControl={
              <RefreshControl
                refreshing={pulling}
                progressViewOffset={top}
                onRefresh={() => void refresh()}
                tintColor={colors.green}
              />
            }
            ListHeaderComponent={
              <View style={{ marginBottom: 2 }}>
                {aboveBar(
                  <>
                    {/* Stays until it is answered. */}
                    {sorting?.ask && things.length > 0 && (
                      <View style={{ marginBottom: 10 }}>
                        <AiQuestion onAnswered={reload} />
                      </View>
                    )}
                    {line && !sortingAway && (
                      <SwipeAway space={10} onAway={putSortingAway}>
                        {(props, tap) => (
                          <LinkRow
                            {...props}
                            icon="list"
                            label={line.label}
                            detail={line.toDo ? undefined : line.detail}
                            mark={line.toDo ? line.detail : undefined}
                            onPress={tap(() => router.push('/sorting'))}
                          />
                        )}
                      </SwipeAway>
                    )}
                    {worth.priced > 0 && !worthAway && (
                      <SwipeAway space={10} onAway={putWorthAway}>
                        {(props) => <Worth {...props} worth={worth} mine={!owner} />}
                      </SwipeAway>
                    )}
                  </>,
                )}
                <View style={{ gap: 10 }}>
                  <Invitations />
                  {coming ? (
                    <LinkRow
                      icon="truck"
                      label={`Delivery ${coming.day}`}
                      detail={`${binNames(coming.bins.map((name) => ({ name })))}, to ${owner ? 'their' : 'your'} door`}
                      onPress={() => router.push('/delivery')}
                    />
                  ) : (
                    canManage &&
                    bins[0] && (
                      <LinkRow
                        icon="truck"
                        label="Have a bin delivered"
                        detail={`To ${owner ? 'their' : 'your'} door${bins[0].price_cents > 0 ? ` for ${formatCents(bins[0].price_cents)}` : ''}`}
                        onPress={() => router.push('/delivery')}
                      />
                    )
                  )}
                  {error && (
                    <Text style={styles.error} accessibilityRole="alert">
                      {error}
                    </Text>
                  )}
                  {things.length > 0 && (
                    <>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        style={styles.bleed}
                        contentContainerStyle={styles.bleedInside}
                      >
                        {STUFF_GROUPS.map((g) => {
                          const on = filters.group === g.key;
                          const n = (g.key === 'all' ? counts.all : counts.group[g.key]) ?? 0;
                          // Most of the time nothing is on its way.
                          if (g.key === 'other' && n === 0 && !on) return null;
                          return (
                            <Pressable
                              key={g.key}
                              accessibilityRole="button"
                              aria-pressed={on}
                              onPress={() => {
                                tapped();
                                setFilters((f) => ({ ...f, group: g.key }));
                              }}
                              style={[styles.tab, on && styles.on]}
                            >
                              <Text style={[styles.tabText, on && { color: colors.white }]}>
                                {g.label} · {n}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </ScrollView>
                      {applied.length > 0 && (
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          keyboardShouldPersistTaps="handled"
                          style={styles.bleed}
                          contentContainerStyle={styles.bleedInside}
                        >
                          {applied.map((c) => (
                            <Pressable
                              key={`${c.part} ${c.key}`}
                              accessibilityRole="button"
                              accessibilityLabel={`Remove filter: ${c.label}`}
                              onPress={() => {
                                tapped();
                                setFilters((f) => toggleStuff(f, c.part, c.key, categories));
                              }}
                              style={styles.applied}
                            >
                              <Text style={styles.appliedText}>{c.label}</Text>
                              <LineIcon name="close" size={14} color={colors.greenDark} />
                            </Pressable>
                          ))}
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => setFilters((f) => ({ ...ALL_STUFF, group: f.group }))}
                            style={styles.clear}
                          >
                            <Text style={styles.clearText}>Clear all</Text>
                          </Pressable>
                        </ScrollView>
                      )}
                      <View style={styles.bar}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Sort: ${STUFF_SORTS.find((s) => s.key === sort)!.label}`}
                          onPress={() => setSheet('sort')}
                          style={styles.sort}
                        >
                          <Text style={styles.tabText}>
                            {STUFF_SORTS.find((s) => s.key === sort)!.label}
                          </Text>
                          <LineIcon name="down" size={16} />
                        </Pressable>
                        <View role="group" aria-label="View" style={styles.views}>
                          {VIEWS.map((v) => (
                            <Pressable
                              key={v.key}
                              accessibilityRole="button"
                              accessibilityLabel={v.label}
                              aria-pressed={view === v.key}
                              onPress={() => {
                                tapped();
                                change({ view: v.key });
                              }}
                              style={[styles.view, view === v.key && styles.viewOn]}
                            >
                              <LineIcon
                                name={v.key}
                                color={view === v.key ? colors.green : colors.muted}
                              />
                            </Pressable>
                          ))}
                        </View>
                      </View>
                      <Text role="status" style={styles.small}>
                        {!narrowed
                          ? stuffSummary(things)
                          : visible.length > 0
                            ? `${search.close ? 'No exact match. Close: ' : ''}${visible.length} of ${things.length} things`
                            : ''}
                      </Text>
                    </>
                  )}
                </View>
              </View>
            }
            ListEmptyComponent={
              loading ? (
                <StuffLoading list={list} />
              ) : nothingYet && owner ? (
                <Text style={styles.small}>Nothing to show here yet.</Text>
              ) : nothingYet ? (
                <NothingStored onBook={() => router.push('/book-pickup')} />
              ) : things.length > 0 ? (
                <NothingFound
                  query={words}
                  filtered={filterCount > 0 || filters.group !== 'all'}
                  onClearSearch={() => setQuery('')}
                  onClearFilters={() => setFilters(ALL_STUFF)}
                />
              ) : undefined
            }
          />
          {sheet === 'filters' && (
            <StuffFilterSheet
              things={search.found}
              filters={filters}
              categories={categories}
              onClose={() => setSheet(undefined)}
              onApply={(next) => {
                setSheet(undefined);
                setFilters(next);
              }}
            />
          )}
          {sheet === 'sort' && (
            <SortSheet
              value={sort}
              onClose={() => setSheet(undefined)}
              onChange={(next) => {
                setSheet(undefined);
                change({ sort: next });
              }}
            />
          )}
        </>
      )}
    </SlidingScreen>
  );
}

const useStyles = themedStyles((colors) => ({
  small: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  category: {
    marginTop: 14,
    fontFamily: type.heading,
    fontSize: 20,
    lineHeight: 26,
    color: colors.ink,
  },
  kind: { marginTop: 4, fontFamily: type.semibold, fontSize: 16, color: colors.ink },
  row: { flexDirection: 'row', gap: 12 },
  worth: {
    padding: 14,
    gap: 2,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  worthLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: 12,
  },
  worthLabel: { fontFamily: type.semibold, fontSize: 16, color: colors.ink },
  worthTotal: { fontFamily: type.heading, fontSize: 26, color: colors.ink },
  error: { fontFamily: type.body, fontSize: 14, color: colors.danger },
  searchRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, paddingBottom: 12 },
  filterButton: {
    minWidth: touch.min + 6,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  filterCount: { fontFamily: type.bold, fontSize: 14, color: colors.white },
  // Runs to the edges of the screen, to show that there is more.
  bleed: { marginHorizontal: -20 },
  bleedInside: { gap: 8, paddingHorizontal: 20 },
  tab: {
    minHeight: touch.min,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: radii.pill,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  on: { backgroundColor: colors.ink, borderColor: colors.ink },
  tabText: { fontFamily: type.semibold, fontSize: 14, color: colors.ink },
  applied: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: radii.pill,
    backgroundColor: colors.greenTint,
  },
  appliedText: { fontFamily: type.semibold, fontSize: 14, color: colors.greenDark },
  clear: { minHeight: touch.min, justifyContent: 'center', paddingHorizontal: 8 },
  clearText: {
    fontFamily: type.semibold,
    fontSize: 14,
    color: colors.ink,
    textDecorationLine: 'underline',
  },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sort: { minHeight: touch.min, flexDirection: 'row', alignItems: 'center', gap: 6 },
  views: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: radii.md,
    backgroundColor: colors.border,
  },
  view: {
    width: touch.min + 4,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm + 1,
  },
  viewOn: { backgroundColor: colors.white },
}));
