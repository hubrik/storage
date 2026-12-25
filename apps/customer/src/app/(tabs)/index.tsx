// "Your stuff": everything they own, to search, filter and sort, as photos or as a list.
import type { Category, MyItem } from '@storage/api';
import {
  ALL_STUFF,
  countStuff,
  filterStuff,
  findThings,
  formatCents,
  searchable,
  sortStuff,
  STUFF_SORTS,
  stuffFilterCount,
  totalWorth,
  worthOf,
  type Searchable,
  type StuffFacts,
} from '@storage/core';
import { colors, radii, touch } from '@storage/ui';
import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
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
import { LineIcon } from '@/components/line-icon';
import { LinkRow } from '@/components/link-row';
import { ScreenTitle } from '@/components/screen-title';
import { SearchField } from '@/components/search-field';
import { NothingFound, NothingStored, StuffLoading } from '@/components/stuff-empty';
import { SortSheet, StuffFilterSheet } from '@/components/stuff-sheets';
import { ThingCard, ThingRow } from '@/components/thing-card';
import { Invitations, WhoseThings } from '@/components/whose-things';
import { type } from '@/lib/fonts';
import { GROUPS, placeName, present } from '@/lib/present';
import { useSession } from '@/lib/session';
import { itemName, listPhoto, useStuff } from '@/lib/stuff';
import { stuffChoices, toggle } from '@/lib/stuff-choices';
import { useStuffPrefs, type StuffView } from '@/lib/stuff-prefs';
import { tapped } from '@/lib/tap';
import { firstName as firstOf, useTeams } from '@/lib/teams';

type Thing = StuffFacts & { item: MyItem; find: Searchable };

const VIEWS: { key: StuffView; label: string }[] = [
  { key: 'photos', label: 'Photos' },
  { key: 'list', label: 'List' },
];

function toThing(item: MyItem, categories: Category[]): Thing {
  return {
    id: item.id,
    name: item.title,
    status: item.status,
    category: item.category,
    size: item.size_category,
    place: item.location,
    own: item.in_own_place,
    hasPhoto: item.photos.length > 0,
    since: item.created_at,
    worth: worthOf(item),
    item,
    find: searchable([
      itemName(item),
      item.brand,
      item.model,
      item.description,
      categories.find((c) => c.slug === item.category)?.name,
      placeName(item),
      present(item).label,
    ]),
  };
}

/** "14 things in 4 bins and 3 oversized spots, 2 on a shelf" */
function summary(all: Thing[]): string {
  const things = all.filter((t) => !t.own);
  const own = all.length - things.length;
  const places = (kind: string) =>
    new Set(things.filter((t) => t.place?.kind === kind).map((t) => t.place!.name)).size;
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const [bins, spots] = [places('bin'), places('spot')];
  const where = [bins && count(bins, 'bin'), spots && count(spots, 'oversized spot')].filter(
    Boolean,
  );
  // Not the ones on the collection shelf: those are on their way out.
  const shelved = things.filter(
    (t) => t.place?.kind === 'shelf' && t.status !== 'ready' && t.status !== 'sold',
  ).length;
  if (things.length === 0) return `${count(own, 'thing')} in your own places`;
  return `${own > 0 ? `${count(own, 'thing')} in your own places, and with us ` : ''}${count(things.length, 'thing')}${where.length ? ` in ${where.join(' and ')}` : ''}${shelved ? `, ${shelved} on a shelf` : ''}`;
}

/** "Estimated value $1,240", and what that is made of. */
function Worth({ things, mine }: { things: Thing[]; mine: boolean }) {
  const { cents, priced, waiting } = totalWorth(things);
  if (priced === 0) return null;
  return (
    <View accessible style={styles.worth}>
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
  const { name: owner } = useTeams().current;
  const { profile } = useSession();
  const { items, photos, categories, sameWords, ownPlaces, loading, error, reload } = useStuff();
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

  const words = query.trim();
  const filterCount = stuffFilterCount(filters);
  const narrowed = !!words || filterCount > 0 || filters.group !== 'all';
  const applied = useMemo(
    () =>
      stuffChoices(categories).flatMap(({ part, choices }) =>
        choices
          .filter((c) => (filters[part] as string[]).includes(c.key))
          .map((c) => ({ ...c, part })),
      ),
    [categories, filters],
  );
  const firstName = profile?.full_name?.split(' ')[0];
  const list = view === 'list';

  async function refresh() {
    setPulling(true);
    await reload();
    setPulling(false);
  }

  const renderItem = useCallback(
    ({ item: { id, item } }: { item: Thing }) => {
      const p = present(item);
      const path = listPhoto(item);
      const url = path && photos[path];
      const Card = list ? ThingRow : ThingCard;
      return (
        <Card
          id={id}
          name={itemName(item)}
          meta={p.meta}
          chip={p.label}
          photo={url ? { url, path } : undefined}
          fg={p.fg}
          bg={p.bg}
          onOpen={openThing}
        />
      );
    },
    [photos, list],
  );

  const nothingYet = !loading && !error && things.length === 0;
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.paper }}>
      <View style={styles.head}>
        {firstName && !owner && <Text style={styles.small}>Hi {firstName},</Text>}
        <ScreenTitle>{owner ? `${firstOf(owner)}’s stuff` : 'Your stuff'}</ScreenTitle>
        <WhoseThings />
        {things.length > 0 && (
          <View style={styles.searchRow}>
            <View style={{ flex: 1 }}>
              <SearchField
                label={owner ? 'Search these things' : 'Search your stuff'}
                value={query}
                onChange={setQuery}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                filterCount > 0 ? `Filter your stuff, ${filterCount} on` : 'Filter your stuff'
              }
              onPress={() => setSheet('filters')}
              style={[styles.filterButton, filterCount > 0 && styles.on]}
            >
              <LineIcon name="filters" color={filterCount > 0 ? colors.white : colors.ink} />
              {filterCount > 0 && <Text style={styles.filterCount}>{filterCount}</Text>}
            </Pressable>
          </View>
        )}
      </View>
      <FlatList
        // The number of columns cannot change on a list that is already there.
        key={view}
        data={visible}
        keyExtractor={(t) => t.id}
        renderItem={renderItem}
        numColumns={list ? 1 : 2}
        columnWrapperStyle={list ? undefined : { gap: 12 }}
        initialNumToRender={10}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ padding: 20, paddingTop: 4, gap: list ? 8 : 12 }}
        refreshControl={
          <RefreshControl
            refreshing={pulling}
            onRefresh={() => void refresh()}
            tintColor={colors.green}
          />
        }
        ListHeaderComponent={
          <View style={{ gap: 10, marginBottom: 2 }}>
            <Invitations />
            {ownPlaces && (
              <LinkRow
                icon="home"
                label={owner ? 'Their own places' : 'Your own places'}
                detail="Garage, basement or anywhere else"
                onPress={() => router.push('/places')}
              />
            )}
            {error && (
              <Text style={styles.error} accessibilityRole="alert">
                {error}
              </Text>
            )}
            {things.length > 0 && (
              <>
                <Worth things={things} mine={!owner} />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  style={styles.bleed}
                  contentContainerStyle={styles.bleedInside}
                >
                  {GROUPS.map((g) => {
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
                          setFilters((f) => toggle(f, c.part, c.key));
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
                    ? summary(things)
                    : visible.length > 0
                      ? `${search.close ? 'No exact match. Close: ' : ''}${visible.length} of ${things.length} things`
                      : ''}
                </Text>
              </>
            )}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <StuffLoading list={list} />
          ) : nothingYet && owner ? (
            <Text style={styles.small}>Nothing to show here yet.</Text>
          ) : nothingYet ? (
            <NothingStored onBook={() => router.navigate('/pickup')} />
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12 },
  small: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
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
  searchRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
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
});
