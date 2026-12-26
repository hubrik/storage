// Book a pickup: the day, the address, and roughly what there is, by tapping. Then add photos while waiting.
import {
  ActionError,
  bookPickup,
  cancelPickup,
  getLastPickupAddress,
  getMyOpenPickup,
  getPickupDates,
  getPickupPrice,
  listMyItems,
  listSites,
  needsCard,
  photoUrls,
  pickupDaysToOffer,
  pickupPriceLine,
  siteLabel,
  startCardSetup,
  type Pickup,
  type Site,
} from '@storage/api';
import {
  addOne,
  dayName,
  firstName,
  formatCents,
  lastOf,
  MAX_PICKUP_THINGS,
  namedThings,
  SIZE_LABELS,
  type PickupChoice,
  type PickupThing,
} from '@storage/core';
import { radii, touch } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Confirm } from '@/components/confirm';
import { PickupChoices } from '@/components/pickup-choices';
import { ScreenTitle } from '@/components/screen-title';
import { SlidingScreen } from '@/components/slide-away';
import { WhoseThings } from '@/components/whose-things';
import { type } from '@/lib/fonts';
import { pickAndUpload } from '@/lib/photos';
import { plainError } from '@/lib/plain-error';
import { openStripe } from '@/lib/stripe';
import { supabase } from '@/lib/supabase';
import { useTeams } from '@/lib/teams';
import { themedStyles, useColors } from '@/lib/theme';

/** What went wrong, shown next to the part it is about. */
type Problem = {
  where: 'load' | 'site' | 'day' | 'address' | 'card' | 'book' | 'cancel' | { photoOf: string };
  text: string;
};

const onlyOne = (sites: Site[]) => (sites.length === 1 ? sites[0] : undefined);

/** The days to choose from at a site, and what a pickup costs there. */
const offerAt = async (site: Site | undefined): Promise<[string[], number]> =>
  site
    ? Promise.all([
        getPickupDates(supabase, site.id, pickupDaysToOffer(site)),
        getPickupPrice(supabase, site.id),
      ])
    : [[], 0];

/** One for each person, so that nothing filled in for one is booked for another. */
export default function PickupTab() {
  const colors = useColors();
  const styles = useStyles();
  const { ownerId, name, everything } = useTeams().current;
  if (name && !everything) {
    return (
      <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.paper }}>
        <View style={{ paddingHorizontal: 20, paddingVertical: 12 }}>
          <ScreenTitle>Pickups</ScreenTitle>
          <WhoseThings />
          <Text style={styles.lede}>
            {name} shared only some places with you, so their pickups are not shown here.
          </Text>
        </View>
      </SafeAreaView>
    );
  }
  return <BookPickup key={ownerId} />;
}

function BookPickup() {
  const colors = useColors();
  const styles = useStyles();
  const { ownerId, name: owner, canManage } = useTeams().current;
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<Pickup | null>(null);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [sites, setSites] = useState<Site[]>([]);
  const [siteId, setSiteId] = useState<string>();
  const [dates, setDates] = useState<string[]>([]);
  const [price, setPrice] = useState(0);
  const [date, setDate] = useState<string>();
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [things, setThings] = useState<PickupThing[]>([]);
  const [cardFirst, setCardFirst] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [asking, setAsking] = useState(false);
  const [kept, setKept] = useState<string[]>([]);
  // Taken off the list by the customer: not offered again, unless they want one more after all.
  const takenOff = useRef(new Map<string, PickupThing>());
  const addressOffered = useRef(false);
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  /** How far to scroll for each to be right under the title. */
  const tops = useRef({ site: 0, day: 0, address: 0 });
  const asked = useRef<string>(undefined);
  const [notice, setNotice] = useState<string>();

  const load = useCallback(async () => {
    if (!ownerId) return;
    try {
      const [pickup, all, noCard] = await Promise.all([
        getMyOpenPickup(supabase, ownerId),
        listSites(supabase),
        // Only the owner can see and add their card. The database checks it when booking.
        owner ? false : needsCard(supabase, ownerId),
      ]);
      setCardFirst(noCard);
      const offered = all.filter((s) => s.pickup_weekdays.length > 0);
      // One place needs no choosing; with several, keep what was chosen.
      const at = offered.find((s) => s.id === asked.current) ?? onlyOne(offered);
      asked.current = at?.id;
      const [days, cost] = await offerAt(at);
      setOpen(pickup);
      setSites(offered);
      // Another place may have been tapped while these loaded.
      if (asked.current === at?.id) {
        setSiteId(at?.id);
        setDates(days);
        setPrice(cost);
      }
      if (pickup) {
        const paths = pickup.pickup_items.flatMap(({ item }) =>
          item.photos.map((p) => p.storage_path),
        );
        setPhotos(await photoUrls(supabase, paths).catch(() => ({})));
      } else {
        // Things from a cancelled pickup are still ours to collect: offer them again.
        const [mine, lastAddress] = await Promise.all([
          listMyItems(supabase, ownerId),
          addressOffered.current ? null : getLastPickupAddress(supabase, ownerId).catch(() => null),
        ]);
        addressOffered.current = true;
        if (lastAddress) setAddress((now) => now || lastAddress);
        const waiting = mine.filter(
          (i) => i.status === 'expected' && i.title && !takenOff.current.has(i.id),
        );
        setKept(waiting.map((i) => i.id));
        setThings((now) => [
          ...waiting
            .filter((i) => !now.some((t) => t.id === i.id))
            .map((i) => ({ id: i.id, title: i.title ?? '', size: i.size_category ?? undefined })),
          ...now,
        ]);
      }
      setProblem((was) => (was?.where === 'load' ? undefined : was));
    } catch {
      setProblem({ where: 'load', text: 'Could not load your pickups.' });
    } finally {
      setLoading(false);
    }
  }, [ownerId, owner]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  function more(choice: PickupChoice) {
    const id = Crypto.randomUUID();
    const off = [...takenOff.current.values()];
    setThings((now) => addOne(now, choice, off, () => id));
  }

  function takeOff(thing: PickupThing | undefined) {
    if (!thing) return;
    takenOff.current.set(thing.id, thing);
    setThings((now) => now.filter((t) => t.id !== thing.id));
  }

  async function chooseSite(id: string) {
    asked.current = id;
    setSiteId(id);
    setDate(undefined);
    setDates([]);
    setPrice(0);
    setProblem((was) => (was?.where === 'site' || was?.where === 'day' ? undefined : was));
    try {
      const [days, cost] = await offerAt(sites.find((s) => s.id === id));
      if (asked.current === id) {
        setDates(days);
        setPrice(cost);
      }
    } catch {
      if (asked.current === id)
        setProblem({ where: 'site', text: 'Could not load the pickup days. Tap it again.' });
    }
  }

  function show(where: 'site' | 'day' | 'address', text: string) {
    setProblem({ where, text });
    list.current?.scrollTo({ y: Math.max(0, tops.current[where] - 12), animated: true });
  }

  async function book() {
    setNotice(undefined);
    if (!siteId) return show('site', 'Pick the place closest to you.');
    if (!date) return show('day', 'Pick a day.');
    if (address.trim().length < 5) return show('address', 'Add your street address.');
    setBusy(true);
    setProblem(undefined);
    try {
      await bookPickup(supabase, {
        pickupId: Crypto.randomUUID(),
        siteId,
        date,
        address,
        notes,
        things,
        ownerId: owner ? ownerId : undefined,
      });
      setThings([]);
      takenOff.current.clear();
      setNotice(`Booked for ${dayName(date)}. Add photos below if you like.`);
      await load();
      list.current?.scrollTo({ y: 0, animated: true });
    } catch (e) {
      const hint = e instanceof ActionError ? e.hint : undefined;
      if (hint === 'no_card' && !owner) setCardFirst(true);
      setProblem({
        where: 'book',
        text:
          owner && hint === 'no_card'
            ? `${owner} has to add a card in their own app first.`
            : owner && hint === 'agreement'
              ? `${owner} has to accept the storage agreement in their own app first.`
              : plainError(e, 'Check what you picked and try again.'),
      });
    } finally {
      setBusy(false);
    }
  }

  async function addCard() {
    if (!ownerId) return;
    setBusy(true);
    setProblem(undefined);
    try {
      await openStripe(await startCardSetup(supabase));
      // Stripe tells us about the card a moment after its page closes.
      let missing = await needsCard(supabase, ownerId);
      for (let i = 0; missing && i < 4; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        missing = await needsCard(supabase, ownerId);
      }
      setCardFirst(missing);
      if (missing)
        setProblem({
          where: 'card',
          text: 'We have no card from you yet. If you just added one, come back to this page in a minute.',
        });
    } catch (e) {
      setProblem({ where: 'card', text: plainError(e, 'Could not open the card page.') });
    } finally {
      setBusy(false);
    }
  }

  async function cancel(pickup: Pickup) {
    setBusy(true);
    setProblem(undefined);
    setNotice(undefined);
    try {
      await cancelPickup(supabase, pickup.id);
      setAddress((now) => now || pickup.address);
      setNotice('Pickup cancelled. Your list is kept below for next time.');
      await load();
      list.current?.scrollTo({ y: 0, animated: true });
    } catch (e) {
      setProblem({
        where: 'cancel',
        text: plainError(e),
      });
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }

  async function addPhoto(itemId: string) {
    setProblem(undefined);
    try {
      if (await pickAndUpload(itemId, 'library')) await load();
    } catch (e) {
      setProblem({
        where: { photoOf: itemId },
        text: plainError(e, 'The photo did not upload.'),
      });
    }
  }

  const named = namedThings(things);
  const priceLine = pickupPriceLine(price, owner);
  const problemAt = (where: Problem['where']) =>
    problem?.where === where && (
      <Text accessibilityRole="alert" style={styles.error}>
        {problem.text}
      </Text>
    );

  if (loading) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator color={colors.green} />
      </SafeAreaView>
    );
  }

  return (
    <SlidingScreen
      header={
        <>
          {' '}
          <ScreenTitle>
            {open || !canManage
              ? `${owner ? `${firstName(owner)}’s` : 'Your'} pickup`
              : 'Book a pickup'}
          </ScreenTitle>
          <WhoseThings />
        </>
      }
    >
      {({ top, bottom, scroll }) => (
        <Animated.ScrollView
          {...scroll}
          ref={list}
          contentContainerStyle={{
            paddingTop: top + 4,
            paddingHorizontal: 20,
            paddingBottom: bottom + 40,
          }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
        >
          {notice && (
            <Text accessibilityRole="alert" style={styles.notice}>
              {notice}
            </Text>
          )}
          {problem?.where === 'load' && (
            <>
              {problemAt('load')}
              <Pressable
                accessibilityRole="button"
                onPress={() => void load()}
                style={[styles.secondary, { marginTop: 10 }]}
              >
                <Text style={styles.secondaryText}>Try again</Text>
              </Pressable>
            </>
          )}

<<<<<<< HEAD
        {open ? (
          <>
            <Text style={styles.lede}>
              {dayName(open.pickup_date)} · {open.address}
            </Text>
            <Text style={styles.small}>
              A driver labels and photographs each thing at the door.{' '}
              {owner ? `${owner} confirms` : 'You confirm'} the count.
            </Text>
            {open.price_cents > 0 && (
              <Text style={styles.small}>
                {formatCents(open.price_cents)} for the pickup, on {owner ? 'their' : 'your'}{' '}
                monthly bill.
              </Text>
            )}
            <Text style={styles.section}>{owner ? 'Their things' : 'Your things'}</Text>
            {open.pickup_items.map(({ item }) => {
              const photo = item.photos[0] ? photos[item.photos[0].storage_path] : undefined;
              return (
                <View key={item.id} style={styles.thing}>
                  {photo ? (
                    <Image
                      source={{ uri: photo }}
                      style={styles.thumb}
                      accessibilityLabel={`Photo of ${item.title ?? 'thing'}`}
                    />
                  ) : (
                    <View style={[styles.thumb, { backgroundColor: colors.storedTint }]} />
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.thingName}>{item.title}</Text>
                    {item.size_category && (
                      <Text style={styles.small}>{SIZE_LABELS[item.size_category]}</Text>
=======
          {open ? (
            <>
              <Text style={styles.lede}>
                {dayName(open.pickup_date)} · {open.address}
              </Text>
              <Text style={styles.small}>
                A driver labels and photographs each thing at the door.{' '}
                {owner ? `${owner} confirms` : 'You confirm'} the count.
              </Text>
              <Text style={styles.section}>{owner ? 'Their things' : 'Your things'}</Text>
              {open.pickup_items.map(({ item }) => {
                const photo = item.photos[0] ? photos[item.photos[0].storage_path] : undefined;
                return (
                  <View key={item.id} style={styles.thing}>
                    {photo ? (
                      <Image
                        source={{ uri: photo }}
                        style={styles.thumb}
                        accessibilityLabel={`Photo of ${item.title ?? 'thing'}`}
                      />
                    ) : (
                      <View style={[styles.thumb, { backgroundColor: colors.storedTint }]} />
>>>>>>> claude/home-plan
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.thingName}>{item.title}</Text>
                      {item.size_category && (
                        <Text style={styles.small}>{SIZE_LABELS[item.size_category]}</Text>
                      )}
                      {typeof problem?.where === 'object' && problem.where.photoOf === item.id && (
                        <Text accessibilityRole="alert" style={[styles.error, { marginTop: 4 }]}>
                          {problem.text}
                        </Text>
                      )}
                    </View>
                    {!photo && canManage && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Add photo of ${item.title ?? 'this thing'}`}
                        onPress={() => void addPhoto(item.id)}
                        style={styles.smallButton}
                      >
                        <Text style={styles.smallButtonText}>Add photo</Text>
                      </Pressable>
                    )}
                  </View>
<<<<<<< HEAD
                  {!photo && canManage && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Add photo of ${item.title ?? 'this thing'}`}
                      onPress={() => void addPhoto(item.id)}
                      style={styles.smallButton}
                    >
                      <Text style={styles.smallButtonText}>Add photo</Text>
                    </Pressable>
                  )}
                </View>
              );
            })}
            {problemAt('cancel')}
            {asking ? (
              <Confirm
                question={`Cancel your pickup on ${dayName(open.pickup_date)}?`}
                detail="We keep your list, so you can book another day."
                yes="Yes, cancel it"
                no="Keep it"
                busy={busy}
                onYes={() => void cancel(open)}
                onNo={() => setAsking(false)}
              />
            ) : (
              canManage && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setAsking(true)}
                  style={[styles.secondary, { marginTop: 20 }]}
                >
                  <Text style={styles.secondaryText}>Cancel this pickup</Text>
                </Pressable>
              )
            )}
          </>
        ) : !canManage ? (
          <Text style={styles.lede}>No pickup is booked. {owner} can book one.</Text>
        ) : (
          <>
            <Text style={styles.lede}>
              We come to {owner ? 'the' : 'your'} door on pickup day, label everything and take it
              to our storage.
            </Text>
            {owner && (
              <Text style={[styles.small, { marginTop: 6 }]}>
                {owner} pays for what you send. The things are theirs.
              </Text>
            )}

            {sites.length > 1 && (
              <>
                <Text
                  style={styles.section}
                  onLayout={(e) => {
                    tops.current.site = e.nativeEvent.layout.y;
                  }}
                >
                  Where are you?
                </Text>
                <View style={styles.wrap} accessibilityRole="radiogroup">
                  {sites.map((s) => (
                    <Pressable
                      key={s.id}
                      accessibilityRole="radio"
                      aria-checked={siteId === s.id}
                      onPress={() => void chooseSite(s.id)}
                      style={[styles.chip, siteId === s.id && styles.chipOn]}
                    >
                      <Text style={[styles.chipText, siteId === s.id && { color: colors.white }]}>
                        {siteLabel(s, sites)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </>
            )}
            {problemAt('site')}

            <Text
              style={styles.section}
              onLayout={(e) => {
                tops.current.day = e.nativeEvent.layout.y;
              }}
            >
              Day
            </Text>
            {dates.length === 0 && (
              <Text style={styles.small}>
                {sites.length === 0
                  ? 'We are not booking pickups right now.'
                  : siteId
                    ? 'Loading the pickup days…'
                    : 'Pick a place first.'}
              </Text>
            )}
            <View style={styles.wrap}>
              {dates.map((d) => (
                <Pressable
                  key={d}
                  accessibilityRole="radio"
                  aria-checked={date === d}
                  onPress={() => {
                    setDate(d);
                    setProblem((was) => (was?.where === 'day' ? undefined : was));
                  }}
                  style={[styles.chip, date === d && styles.chipOn]}
                >
                  <Text style={[styles.chipText, date === d && { color: colors.white }]}>
                    {dayName(d)}
                  </Text>
                </Pressable>
              ))}
            </View>

            {problemAt('day')}

            <Text
              style={styles.section}
              onLayout={(e) => {
                tops.current.address = e.nativeEvent.layout.y;
              }}
            >
              Address
            </Text>
            <TextInput
              accessibilityLabel="Street address"
              value={address}
              onChangeText={(text) => {
                setAddress(text);
                setProblem((was) => (was?.where === 'address' ? undefined : was));
              }}
              placeholder="Street address and city"
              placeholderTextColor={colors.muted}
              style={styles.input}
              autoComplete="street-address"
            />
            {problemAt('address')}

            <Text style={styles.section}>What are we picking up?</Text>
            <Text style={[styles.small, { marginBottom: 10 }]}>
              Tap what you have. A rough count is fine: the driver counts everything with you at
              your door.
            </Text>
            {things.some((t) => kept.includes(t.id)) && (
              <Text style={[styles.small, { marginBottom: 10 }]}>
                Kept from last time. Take off anything we should leave this time.
              </Text>
            )}
            {named.map((t) => (
              <View key={t.id} style={styles.thing}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.thingName}>{t.title}</Text>
                  {t.size && <Text style={styles.small}>{SIZE_LABELS[t.size]}</Text>}
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${t.title}`}
                  onPress={() => takeOff(t)}
                  style={styles.smallButton}
                >
                  <Text style={styles.smallButtonText}>Remove</Text>
                </Pressable>
              </View>
            ))}
            <PickupChoices
              things={things}
              full={things.length >= MAX_PICKUP_THINGS}
              onMore={more}
              onFewer={(choice) => takeOff(lastOf(things, choice))}
            />

            <Text style={styles.section}>Anything the driver should know?</Text>
            <TextInput
              accessibilityLabel="Notes for the driver"
              value={notes}
              onChangeText={setNotes}
              placeholder="Optional, e.g. stairs, or a heavy dresser"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            {cardFirst && (
              <>
                <Text style={styles.section}>Card for your bill</Text>
                <Text style={styles.small}>
                  Save a card before your first pickup. Nothing is charged now. On the first of each
                  month we charge what your sales do not cover.
                </Text>
                {problemAt('card')}
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => void addCard()}
                  style={[styles.secondary, { marginTop: 10 }]}
                >
                  <Text style={styles.secondaryText}>Add a card</Text>
                </Pressable>
              </>
            )}

            {priceLine && <Text style={[styles.small, { marginTop: 20 }]}>{priceLine}</Text>}
            {problemAt('book')}
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: busy || cardFirst || things.length === 0 }}
              disabled={busy || cardFirst || things.length === 0}
              onPress={() => void book()}
              style={[
                styles.primary,
                (busy || cardFirst || things.length === 0) && { opacity: 0.6 },
              ]}
            >
              {busy ? (
                <ActivityIndicator color={colors.white} />
=======
                );
              })}
              {problemAt('cancel')}
              {asking ? (
                <Confirm
                  question={`Cancel your pickup on ${dayName(open.pickup_date)}?`}
                  detail="We keep your list, so you can book another day."
                  yes="Yes, cancel it"
                  no="Keep it"
                  busy={busy}
                  onYes={() => void cancel(open)}
                  onNo={() => setAsking(false)}
                />
>>>>>>> claude/home-plan
              ) : (
                canManage && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setAsking(true)}
                    style={[styles.secondary, { marginTop: 20 }]}
                  >
                    <Text style={styles.secondaryText}>Cancel this pickup</Text>
                  </Pressable>
                )
              )}
            </>
          ) : !canManage ? (
            <Text style={styles.lede}>No pickup is booked. {owner} can book one.</Text>
          ) : (
            <>
              <Text style={styles.lede}>
                We come to {owner ? 'the' : 'your'} door on pickup day, label everything and take it
                to our storage.
              </Text>
              {owner && (
                <Text style={[styles.small, { marginTop: 6 }]}>
                  {owner} pays for what you send. The things are theirs.
                </Text>
              )}

              {sites.length > 1 && (
                <>
                  <Text
                    style={styles.section}
                    onLayout={(e) => {
                      tops.current.site = e.nativeEvent.layout.y - top;
                    }}
                  >
                    Where are you?
                  </Text>
                  <View style={styles.wrap} accessibilityRole="radiogroup">
                    {sites.map((s) => (
                      <Pressable
                        key={s.id}
                        accessibilityRole="radio"
                        aria-checked={siteId === s.id}
                        onPress={() => void chooseSite(s.id)}
                        style={[styles.chip, siteId === s.id && styles.chipOn]}
                      >
                        <Text style={[styles.chipText, siteId === s.id && { color: colors.white }]}>
                          {siteLabel(s, sites)}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </>
              )}
              {problemAt('site')}

              <Text
                style={styles.section}
                onLayout={(e) => {
                  tops.current.day = e.nativeEvent.layout.y - top;
                }}
              >
                Day
              </Text>
              {dates.length === 0 && (
                <Text style={styles.small}>
                  {sites.length === 0
                    ? 'We are not booking pickups right now.'
                    : siteId
                      ? 'Loading the pickup days…'
                      : 'Pick a place first.'}
                </Text>
              )}
              <View style={styles.wrap}>
                {dates.map((d) => (
                  <Pressable
                    key={d}
                    accessibilityRole="radio"
                    aria-checked={date === d}
                    onPress={() => {
                      setDate(d);
                      setProblem((was) => (was?.where === 'day' ? undefined : was));
                    }}
                    style={[styles.chip, date === d && styles.chipOn]}
                  >
                    <Text style={[styles.chipText, date === d && { color: colors.white }]}>
                      {dayName(d)}
                    </Text>
                  </Pressable>
                ))}
              </View>

              {problemAt('day')}

              <Text
                style={styles.section}
                onLayout={(e) => {
                  tops.current.address = e.nativeEvent.layout.y - top;
                }}
              >
                Address
              </Text>
              <TextInput
                accessibilityLabel="Street address"
                value={address}
                onChangeText={(text) => {
                  setAddress(text);
                  setProblem((was) => (was?.where === 'address' ? undefined : was));
                }}
                placeholder="Street address and city"
                placeholderTextColor={colors.muted}
                style={styles.input}
                autoComplete="street-address"
              />
              {problemAt('address')}

              <Text style={styles.section}>What are we picking up?</Text>
              <Text style={[styles.small, { marginBottom: 10 }]}>
                Tap what you have. A rough count is fine: the driver counts everything with you at
                your door.
              </Text>
              {things.some((t) => kept.includes(t.id)) && (
                <Text style={[styles.small, { marginBottom: 10 }]}>
                  Kept from last time. Take off anything we should leave this time.
                </Text>
              )}
              {named.map((t) => (
                <View key={t.id} style={styles.thing}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.thingName}>{t.title}</Text>
                    {t.size && <Text style={styles.small}>{SIZE_LABELS[t.size]}</Text>}
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${t.title}`}
                    onPress={() => takeOff(t)}
                    style={styles.smallButton}
                  >
                    <Text style={styles.smallButtonText}>Remove</Text>
                  </Pressable>
                </View>
              ))}
              <PickupChoices
                things={things}
                full={things.length >= MAX_PICKUP_THINGS}
                onMore={more}
                onFewer={(choice) => takeOff(lastOf(things, choice))}
              />

              <Text style={styles.section}>Anything the driver should know?</Text>
              <TextInput
                accessibilityLabel="Notes for the driver"
                value={notes}
                onChangeText={setNotes}
                placeholder="Optional, e.g. stairs, or a heavy dresser"
                placeholderTextColor={colors.muted}
                style={styles.input}
              />

              {cardFirst && (
                <>
                  <Text style={styles.section}>Card for your bill</Text>
                  <Text style={styles.small}>
                    Save a card before your first pickup. Nothing is charged now. On the first of
                    each month we charge what your sales do not cover.
                  </Text>
                  {problemAt('card')}
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => void addCard()}
                    style={[styles.secondary, { marginTop: 10 }]}
                  >
                    <Text style={styles.secondaryText}>Add a card</Text>
                  </Pressable>
                </>
              )}

              {problemAt('book')}
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: busy || cardFirst || things.length === 0 }}
                disabled={busy || cardFirst || things.length === 0}
                onPress={() => void book()}
                style={[
                  styles.primary,
                  (busy || cardFirst || things.length === 0) && { opacity: 0.6 },
                ]}
              >
                {busy ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <Text style={styles.primaryText}>
                    {things.length === 0
                      ? 'Tap what you have first'
                      : cardFirst
                        ? 'Add a card first'
                        : `Book pickup of ${things.length} ${things.length === 1 ? 'thing' : 'things'}`}
                  </Text>
                )}
              </Pressable>
            </>
          )}
        </Animated.ScrollView>
      )}
    </SlidingScreen>
  );
}

const useStyles = themedStyles((colors) => ({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.paper,
  },
  lede: {
    marginTop: 6,
    fontFamily: type.body,
    fontSize: 15,
    lineHeight: 21,
    color: colors.inkSoft,
  },
  small: { fontFamily: type.body, fontSize: 13, lineHeight: 18, color: colors.muted },
  notice: {
    marginTop: 14,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.green,
    color: colors.white,
    fontFamily: type.body,
    fontSize: 14,
    lineHeight: 20,
  },
  error: {
    marginTop: 14,
    fontFamily: type.body,
    fontSize: 14,
    lineHeight: 20,
    color: colors.danger,
  },
  section: {
    marginTop: 22,
    marginBottom: 8,
    fontFamily: type.bold,
    fontSize: 13,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: touch.min,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: radii.pill,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontFamily: type.semibold, fontSize: 14, color: colors.ink },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    fontFamily: type.body,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.white,
  },
  thing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    marginBottom: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  thumb: { width: 48, height: 48, borderRadius: 10 },
  thingName: { fontFamily: type.semibold, fontSize: 15, color: colors.ink },
  smallButton: {
    minHeight: touch.min,
    minWidth: touch.min,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  smallButtonText: { fontFamily: type.semibold, fontSize: 13, color: colors.green },
  primary: {
    marginTop: 22,
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { fontFamily: type.semibold, fontSize: 16, color: colors.white },
  secondary: {
    minHeight: touch.min,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
  },
  secondaryText: { fontFamily: type.semibold, fontSize: 15, color: colors.ink },
}));
