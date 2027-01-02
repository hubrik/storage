// "My stuff": everything they own, their teams have and others share with them in one list, to search, filter and sort, as photos or as a list.
import {
  allStuffTitle,
  askToDelete,
  binNames,
  canDelete,
  canGive,
  canMove,
  canTag,
  deleteThings,
  deliveryOf,
  factsOf,
  galleryPhotos,
  itemName,
  listPhoto,
  ownerChoices,
  ownerKey,
  shelveStuff,
  sortLineOf,
  smallest,
  groupsToShow,
  stuffChoices,
  stuffMark,
  toggleStuff,
  wordsOf,
  type Category,
  type Inventories,
  type MyItem,
  type WhoseInList,
} from '@storage/api';
import {
  ALL_STUFF,
  countStuff,
  dayName,
  filterStuff,
  findThings,
  formatCents,
  searchable,
  sortStuff,
  STUFF_SORTS,
  stuffFilterCount,
  tagText,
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
import { Confirm } from '@/components/confirm';
import { ChosenActions, ChosenCount } from '@/components/chosen-actions';
import { GiveSheet, MoveSheet, TagSheet } from '@/components/chosen-sheets';
import { LineIcon } from '@/components/line-icon';
import { LinkRow } from '@/components/link-row';
import { useShowPhotos } from '@/components/photo-viewer';
import { Outcome } from '@/components/primitives';
import { ScreenTitle } from '@/components/screen-title';
import { SlidingScreen } from '@/components/slide-away';
import { SearchField } from '@/components/search-field';
import { NothingFound, NothingStored, StuffLoading } from '@/components/stuff-empty';
import { SortSheet, StuffFilterSheet } from '@/components/stuff-sheets';
import { BookPickup } from '@/components/to-storage';
import { SwipeAway } from '@/components/swipe-away';
import { ThingCard, ThingRow } from '@/components/thing-card';
import { Invitations } from '@/components/whose-things';
import { type } from '@/lib/fonts';
import { present } from '@/lib/present';
import { plainError } from '@/lib/plain-error';
import { usePutAway } from '@/lib/put-away';
import { useSession } from '@/lib/session';
import { linksTo, useStuff } from '@/lib/stuff';
import { useStuffPrefs, type StuffView } from '@/lib/stuff-prefs';
import { supabase } from '@/lib/supabase';
import { tapped } from '@/lib/tap';
import { useTeams } from '@/lib/teams';
import { themedStyles, useColors } from '@/lib/theme';

type Thing = StuffFacts & { item: MyItem; find: Searchable; whose?: WhoseInList; mark?: string };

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

function toThing(
  item: MyItem,
  categories: Category[],
  owners: Record<string, WhoseInList>,
  all: Inventories,
): Thing {
  const whose = owners[item.id];
  const find = searchable([...wordsOf(item, categories), whose?.whose]);
  const mark = stuffMark(item, owners, all);
  return { ...factsOf(item), owner: ownerKey(item), item, find, whose, mark };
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

/** After signing in as someone else it starts without the search and filters of the last. */
export default function Stuff() {
  return <StuffOf key={useSession().session?.user.id} />;
}

function StuffOf() {
  const colors = useColors();
  const styles = useStyles();
  const { all, choose: showWhose } = useTeams();
  /** Also things of others. */
  const several = all.length > 1;
  const { items, owners, photos, categories, sameWords, accounts, loading, error, reload } =
    useStuff();
  const { session, open } = useSession();
  const userId = session?.user.id;
  const { view, sort, change } = useStuffPrefs();
  const [filters, setFilters] = useState(ALL_STUFF);
  const [query, setQuery] = useState('');
  const [sheet, setSheet] = useState<'filters' | 'sort' | 'move' | 'give' | 'tag'>();
  const [pulling, setPulling] = useState(false);
  /** The things to delete, tag, move or give away, while they are being chosen. */
  const [chosen, setChosen] = useState<ReadonlySet<string>>();
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [outcome, setOutcome] = useState<{ text: string; ok?: boolean; pickup?: boolean }>();

  const things = useMemo(
    () =>
      items.filter((i) => i.status !== 'returned').map((i) => toThing(i, categories, owners, all)),
    [items, categories, owners, all],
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
      return delivery && item.location
        ? [{ delivery, bin: item.location.name, ownerId: item.owner_id }]
        : [];
    });
    return (
      on[0] && {
        day: dayName(on[0].delivery.delivery_date),
        ownerId: on[0].ownerId,
        bins: [...new Set(on.filter((o) => o.ownerId === on[0]!.ownerId).map((o) => o.bin))].sort(),
      }
    );
  }, [items]);
  // Of those whose things are picked, so that what a team owns can be told from what is in its spaces.
  const worth = useMemo(
    () => totalWorth(filterStuff(things, { ...ALL_STUFF, owners: filters.owners })),
    [things, filters.owners],
  );
  const whoseChoices = useMemo(
    () => ownerChoices({ items: things.map((t) => t.item), owners }, all),
    [things, owners, all],
  );
  const [sortingAway, putSortingAway] = usePutAway('sorting');
  const [worthAway, putWorthAway] = usePutAway('worth');
  const line = sortLineOf(accounts, items);
  const askAi = accounts[0]?.sorting?.ask;
  const toBring = accounts.find((a) => a.bins.length > 0);

  /** Deliveries are about one account at a time, which is chosen there. */
  function openDelivery(ownerId: string) {
    const whose = all.find((i) => i.ownerId === ownerId);
    if (whose) showWhose(whose.key);
    router.push('/delivery');
  }

  const words = query.trim();
  const filterCount = stuffFilterCount(filters);
  const narrowed = !!words || filterCount > 0 || filters.group !== 'all';
  const applied = useMemo(
    () =>
      stuffChoices(categories, filters, whoseChoices).flatMap(({ part, choices }) =>
        choices
          .filter((c) => (filters[part] as string[]).includes(c.key))
          .map((c) => ({ ...c, part })),
      ),
    [categories, filters, whoseChoices],
  );
  const list = view === 'list';
  const choosing = chosen !== undefined;
  /** What can be done with a thing. What someone else has in a space of the team stays theirs. */
  const can = useCallback(
    ({ item, whose }: Pick<Thing, 'item' | 'whose'>) => {
      const change = whose ? whose.can_change : item.owner_id === userId;
      return {
        delete: change && canDelete(item),
        move: (whose ? whose.can_move : change) && canMove(item),
        store: change && canMove(item),
        give: canGive(item, userId),
        tag: change && canTag(item),
      };
    },
    [userId],
  );
  const selectable = useCallback(
    (t: Thing) => {
      const { delete: del, move, give, tag } = can(t);
      return del || move || give || tag;
    },
    [can],
  );
  // One that changed in the meantime, or went, is not in it any more.
  const picked = chosen ? things.filter((t) => chosen.has(t.id) && selectable(t)) : [];
  const these = (action: keyof ReturnType<typeof can>) =>
    picked.filter((t) => can(t)[action]).map((t) => t.item);
  const toDelete = these('delete');
  const stay = picked.length - toDelete.length;
  const onScreen = visible.filter(selectable);
  const allChosen = onScreen.length > 0 && onScreen.every((t) => chosen?.has(t.id));

  const choose = useCallback((id: string) => {
    tapped();
    setAsking(false);
    setChosen((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);

  /** After several were tagged, moved or given away. */
  async function changed(text: string, pickup = false) {
    setSheet(undefined);
    stopChoosing();
    setOutcome({ text, ok: true, pickup });
    await reload();
  }

  function stopChoosing() {
    setChosen(undefined);
    setAsking(false);
  }

  async function deleteChosen() {
    setDeleting(true);
    setOutcome(undefined);
    try {
      await deleteThings(
        supabase,
        toDelete.map((i) => i.id),
      );
      await reload();
      setOutcome({
        text: toDelete.length === 1 ? '1 thing deleted.' : `${toDelete.length} things deleted.`,
        ok: true,
      });
      stopChoosing();
    } catch (e) {
      setOutcome({ text: plainError(e) });
      setAsking(false);
    } finally {
      setDeleting(false);
    }
  }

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
    (thing: Thing) => {
      const { id, item, mark } = thing;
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
          note={[mark, tagText(item.tags)].filter(Boolean).join(' · ') || undefined}
          chip={p.label}
          photo={url ? { url, path } : undefined}
          fg={p.fg}
          bg={p.bg}
          photoCount={item.photos.length}
          chosen={chosen?.has(id)}
          locked={choosing && !selectable(thing)}
          onOpen={choosing ? choose : openThing}
          onPhotos={look}
        />
      );
    },
    [photos, list, look, colors, chosen, choosing, choose, selectable],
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

  const question = askToDelete(toDelete);
  const nothingYet = !loading && !error && things.length === 0;
  return (
    <SlidingScreen
      bar={
        choosing &&
        (asking ? (
          <Confirm
            {...question}
            detail={
              stay > 0
                ? `${question.detail} The other ${stay === 1 ? 'one stays' : `${stay} stay`}.`
                : question.detail
            }
            no={toDelete.length === 1 ? 'Keep it' : 'Keep them'}
            busy={deleting}
            onYes={() => void deleteChosen()}
            onNo={() => setAsking(false)}
          />
        ) : (
          <ChosenActions
            onDelete={toDelete.length > 0 ? () => setAsking(true) : undefined}
            onTag={these('tag').length > 0 ? () => setSheet('tag') : undefined}
            onMove={these('move').length > 0 ? () => setSheet('move') : undefined}
            onGive={these('give').length > 0 ? () => setSheet('give') : undefined}
            notes={[
              picked.some((t) => !canDelete(t.item)) &&
                'What we have for you cannot be moved or deleted here: bring it home first.',
              picked.some((t) => t.item.status === 'expected') &&
                'What waits for a pickup cannot be moved.',
              picked.some((t) => t.whose && !t.whose.can_change) &&
                'What belongs to someone else is only theirs to delete or give away.',
              picked.some((t) => t.item.shared && t.item.owner_id !== userId) &&
                'What is the team’s can only be given away by whoever holds its account.',
            ]}
          />
        ))
      }
      header={
        <>
          <ScreenTitle>{allStuffTitle(all)}</ScreenTitle>
          {things.length > 0 && (
            <View style={styles.searchRow}>
              <View style={{ flex: 1 }}>
                <SearchField
                  label={several ? 'Search these things' : 'Search my stuff'}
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
          )}
          {outcome && (
            <View style={styles.chooseRow}>
              <View style={{ flex: 1 }}>
                <Outcome text={outcome.text} ok={outcome.ok} />
              </View>
            </View>
          )}
          {outcome?.pickup && !choosing && (
            <View style={{ marginTop: 8 }}>
              <BookPickup />
            </View>
          )}
          {choosing && (
            <ChosenCount
              count={picked.length}
              all={onScreen.length}
              allChosen={allChosen}
              onAll={() => {
                tapped();
                setAsking(false);
                setChosen(new Set(allChosen ? [] : onScreen.map((t) => t.id)));
              }}
              onCancel={stopChoosing}
            />
          )}
        </>
      }
    >
      {({ top, bottom, scroll }) => (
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
              paddingTop: top + 4,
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
                {/* Stays until it is answered. */}
                {askAi && !choosing && things.length > 0 && (
                  <View style={{ marginBottom: 10 }}>
                    <AiQuestion onAnswered={reload} />
                  </View>
                )}
                {line && !choosing && !sortingAway && (
                  <SwipeAway space={10} onAway={putSortingAway}>
                    {(props, tap) => (
                      <LinkRow
                        {...props}
                        icon="list"
                        label={line.label}
                        detail={line.toDo ? undefined : line.detail}
                        mark={line.toDo ? line.detail : undefined}
                        onPress={tap(() =>
                          router.push({
                            pathname: '/sorting',
                            params: { of: line.account.of.ownerId },
                          }),
                        )}
                      />
                    )}
                  </SwipeAway>
                )}
                {worth.priced > 0 && !choosing && !worthAway && (
                  <SwipeAway space={10} onAway={putWorthAway}>
                    {(props) => <Worth {...props} worth={worth} mine={!several} />}
                  </SwipeAway>
                )}
                <View style={{ gap: 10 }}>
                  <Invitations />
                  {coming ? (
                    <LinkRow
                      icon="truck"
                      label={`Delivery ${coming.day}`}
                      detail={`${binNames(coming.bins.map((name) => ({ name })))}, to ${coming.ownerId === userId ? 'your' : 'their'} door`}
                      onPress={() => openDelivery(coming.ownerId)}
                    />
                  ) : (
                    toBring?.bins[0] && (
                      <LinkRow
                        icon="truck"
                        label="Have a bin delivered"
                        detail={`To ${toBring.of.name ? 'their' : 'your'} door${toBring.bins[0].price_cents > 0 ? ` for ${formatCents(toBring.bins[0].price_cents)}` : ''}`}
                        onPress={() => openDelivery(toBring.of.ownerId)}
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
                        {groupsToShow(counts, filters.group, open).map((g) => {
                          const on = filters.group === g.key;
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
                                {g.label} · {g.n}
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
                        {!choosing && things.some(selectable) && (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Select things"
                            onPress={() => {
                              tapped();
                              setOutcome(undefined);
                              setChosen(new Set());
                            }}
                            style={[styles.sort, styles.select]}
                          >
                            <LineIcon name="select" size={18} />
                            <Text style={styles.tabText}>Select</Text>
                          </Pressable>
                        )}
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
                      {narrowed && visible.length > 0 && (
                        <Text role="status" style={styles.small}>
                          {`${search.close ? 'No exact match. Close: ' : ''}${visible.length} of ${things.length} things`}
                        </Text>
                      )}
                    </>
                  )}
                </View>
              </View>
            }
            ListEmptyComponent={
              loading ? (
                <StuffLoading list={list} />
              ) : nothingYet ? (
                <NothingStored
                  onAdd={() => router.push('/add')}
                  onBook={open.storage ? () => router.push('/book-pickup') : undefined}
                />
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
              owners={whoseChoices}
              onClose={() => setSheet(undefined)}
              onApply={(next) => {
                setSheet(undefined);
                setFilters(next);
              }}
            />
          )}
          {sheet === 'move' && (
            <MoveSheet
              items={these('move')}
              toStore={these('store')}
              onClose={() => setSheet(undefined)}
              onDone={changed}
            />
          )}
          {sheet === 'tag' && (
            <TagSheet items={these('tag')} onClose={() => setSheet(undefined)} onDone={changed} />
          )}
          {sheet === 'give' && userId && (
            <GiveSheet
              items={these('give')}
              userId={userId}
              onClose={() => setSheet(undefined)}
              onDone={changed}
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
  chooseRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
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
  select: { marginLeft: 'auto', marginRight: 6, paddingHorizontal: 10 },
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
