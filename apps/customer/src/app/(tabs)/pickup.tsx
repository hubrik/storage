// Book a pickup: the day, the address, and a list of things. Then add photos while waiting.
import {
  ActionError,
  bookPickup,
  cancelPickup,
  getMyOpenPickup,
  getPickupDates,
  listMyItems,
  listSites,
  needsCard,
  photoUrls,
  siteLabel,
  startCardSetup,
  type Pickup,
  type Site,
} from '@storage/api';
import { SIZE_LABELS, type SizeCategory } from '@storage/core';
import { colors, radii, touch } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Confirm } from '@/components/confirm';
import { type } from '@/lib/fonts';
import { pickAndUpload } from '@/lib/photos';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { openStripe } from '@/lib/stripe';
import { supabase } from '@/lib/supabase';

type Thing = { id: string; title: string; size?: SizeCategory };
/** What went wrong, shown next to the part it is about. */
type Problem = {
  where: 'load' | 'site' | 'day' | 'address' | 'card' | 'book' | 'cancel' | { photoOf: string };
  text: string;
};
const SIZES: SizeCategory[] = ['small', 'medium', 'large', 'oversized'];

const dayName = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-CA', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });

/** A month ahead for one or two days a week. More days a week need no more to choose from. */
const daysToOffer = (site?: Site) => (site && site.pickup_weekdays.length > 1 ? 8 : 4);

const onlyOne = (sites: Site[]) => (sites.length === 1 ? sites[0] : undefined);

export default function BookPickup() {
  const userId = useSession().session?.user.id;
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<Pickup | null>(null);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [sites, setSites] = useState<Site[]>([]);
  const [siteId, setSiteId] = useState<string>();
  const [dates, setDates] = useState<string[]>([]);
  const [date, setDate] = useState<string>();
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [things, setThings] = useState<Thing[]>([]);
  const [draft, setDraft] = useState('');
  const [draftSize, setDraftSize] = useState<SizeCategory>();
  const [cardFirst, setCardFirst] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [asking, setAsking] = useState(false);
  const [kept, setKept] = useState(false);
  const removed = useRef(new Set<string>());
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const tops = useRef({ site: 0, day: 0, address: 0 });
  const asked = useRef<string>(undefined);
  const [notice, setNotice] = useState<string>();

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      const [pickup, all, noCard] = await Promise.all([
        getMyOpenPickup(supabase, userId),
        listSites(supabase),
        needsCard(supabase, userId),
      ]);
      setCardFirst(noCard);
      const offered = all.filter((s) => s.pickup_weekdays.length > 0);
      // One place needs no choosing; with several, keep what was chosen.
      const at = offered.find((s) => s.id === asked.current) ?? onlyOne(offered);
      asked.current = at?.id;
      const days = at ? await getPickupDates(supabase, at.id, daysToOffer(at)) : [];
      setOpen(pickup);
      setSites(offered);
      // Another place may have been tapped while these loaded.
      if (asked.current === at?.id) {
        setSiteId(at?.id);
        setDates(days);
      }
      if (pickup) {
        const paths = pickup.pickup_items.flatMap(({ item }) =>
          item.photos.map((p) => p.storage_path),
        );
        setPhotos(await photoUrls(supabase, paths).catch(() => ({})));
      } else {
        // Things from a cancelled pickup are still ours to collect: offer them again.
        const waiting = (await listMyItems(supabase, userId)).filter(
          (i) => i.status === 'expected' && i.title && !removed.current.has(i.id),
        );
        setKept(waiting.length > 0);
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
  }, [userId]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Something typed but not added yet still counts.
  const all: Thing[] = draft.trim()
    ? [...things, { id: 'draft', title: draft.trim(), size: draftSize }]
    : things;

  function addThing(): Thing[] {
    if (!draft.trim()) return things;
    const next = all.map((t) => (t.id === 'draft' ? { ...t, id: Crypto.randomUUID() } : t));
    setThings(next);
    setDraft('');
    setDraftSize(undefined);
    return next;
  }

  async function chooseSite(id: string) {
    asked.current = id;
    setSiteId(id);
    setDate(undefined);
    setDates([]);
    setProblem((was) => (was?.where === 'site' || was?.where === 'day' ? undefined : was));
    try {
      const days = await getPickupDates(supabase, id, daysToOffer(sites.find((s) => s.id === id)));
      if (asked.current === id) setDates(days);
    } catch {
      if (asked.current === id)
        setProblem({ where: 'site', text: 'Could not load the pickup days. Tap it again.' });
    }
  }

  function show(where: 'site' | 'day' | 'address', text: string) {
    setProblem({ where, text });
    scroll.current?.scrollTo({ y: Math.max(0, tops.current[where] - 12), animated: true });
  }

  async function book() {
    setNotice(undefined);
    if (!siteId) return show('site', 'Pick the place closest to you.');
    if (!date) return show('day', 'Pick a day.');
    if (address.trim().length < 5) return show('address', 'Add your street address.');
    const list = addThing();
    setBusy(true);
    setProblem(undefined);
    try {
      await bookPickup(supabase, {
        pickupId: Crypto.randomUUID(),
        siteId,
        date,
        address,
        notes,
        things: list,
      });
      setThings([]);
      removed.current.clear();
      setNotice(`Booked for ${dayName(date)}. Add photos below if you like.`);
      await load();
      scroll.current?.scrollTo({ y: 0, animated: true });
    } catch (e) {
      if (e instanceof ActionError && e.hint === 'no_card') setCardFirst(true);
      setProblem({
        where: 'book',
        text: plainError(e, 'Check your list: each thing needs a short name.'),
      });
    } finally {
      setBusy(false);
    }
  }

  async function addCard() {
    if (!userId) return;
    setBusy(true);
    setProblem(undefined);
    try {
      await openStripe(await startCardSetup(supabase));
      // Stripe tells us about the card a moment after its page closes.
      let missing = await needsCard(supabase, userId);
      for (let i = 0; missing && i < 4; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        missing = await needsCard(supabase, userId);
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
      scroll.current?.scrollTo({ y: 0, animated: true });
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
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView
        ref={scroll}
        contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
      >
        <Text accessibilityRole="header" style={styles.h1}>
          {open ? 'Your pickup' : 'Book a pickup'}
        </Text>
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

        {open ? (
          <>
            <Text style={styles.lede}>
              {dayName(open.pickup_date)} · {open.address}
            </Text>
            <Text style={styles.small}>
              A driver labels and photographs each thing at your door. You confirm the count.
            </Text>
            <Text style={styles.section}>Your things</Text>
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
                    <Text style={styles.small}>
                      {item.size_category ? SIZE_LABELS[item.size_category] : 'Size not given'}
                    </Text>
                    {typeof problem?.where === 'object' && problem.where.photoOf === item.id && (
                      <Text accessibilityRole="alert" style={[styles.error, { marginTop: 4 }]}>
                        {problem.text}
                      </Text>
                    )}
                  </View>
                  {!photo && (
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
              <Pressable
                accessibilityRole="button"
                onPress={() => setAsking(true)}
                style={[styles.secondary, { marginTop: 20 }]}
              >
                <Text style={styles.secondaryText}>Cancel this pickup</Text>
              </Pressable>
            )}
          </>
        ) : (
          <>
            <Text style={styles.lede}>
              We come to your door on pickup day, label everything and take it to our storage.
            </Text>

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
            <TextInput
              accessibilityLabel="Notes for the driver"
              value={notes}
              onChangeText={setNotes}
              placeholder="Notes for the driver (optional)"
              placeholderTextColor={colors.muted}
              style={[styles.input, { marginTop: 8 }]}
            />

            <Text style={styles.section}>What are we picking up?</Text>
            {kept && things.length > 0 && (
              <Text style={[styles.small, { marginBottom: 8 }]}>
                Kept from last time. Remove anything we should leave this time.
              </Text>
            )}
            {things.map((t) => (
              <View key={t.id} style={styles.thing}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.thingName}>{t.title}</Text>
                  <Text style={styles.small}>
                    {t.size ? SIZE_LABELS[t.size] : 'Size not given'}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${t.title}`}
                  onPress={() => {
                    removed.current.add(t.id);
                    setThings((now) => now.filter((x) => x.id !== t.id));
                  }}
                  style={styles.smallButton}
                >
                  <Text style={styles.smallButtonText}>Remove</Text>
                </Pressable>
              </View>
            ))}
            <TextInput
              accessibilityLabel="Name of a thing"
              value={draft}
              onChangeText={setDraft}
              placeholder="e.g. Skis, box of books"
              placeholderTextColor={colors.muted}
              style={styles.input}
              onSubmitEditing={() => addThing()}
              returnKeyType="done"
            />
            <View style={[styles.wrap, { marginTop: 8 }]}>
              {SIZES.map((s) => (
                <Pressable
                  key={s}
                  accessibilityRole="radio"
                  aria-checked={draftSize === s}
                  onPress={() => setDraftSize(s)}
                  style={[styles.chip, draftSize === s && styles.chipOn]}
                >
                  <Text style={[styles.chipText, draftSize === s && { color: colors.white }]}>
                    {SIZE_LABELS[s]}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => addThing()}
              style={[styles.secondary, { marginTop: 10 }]}
            >
              <Text style={styles.secondaryText}>Add to the list</Text>
            </Pressable>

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

            {problemAt('book')}
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: busy || cardFirst || all.length === 0 }}
              disabled={busy || cardFirst || all.length === 0}
              onPress={() => void book()}
              style={[styles.primary, (busy || cardFirst || all.length === 0) && { opacity: 0.6 }]}
            >
              {busy ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={styles.primaryText}>
                  {all.length === 0
                    ? 'Add your things first'
                    : cardFirst
                      ? 'Add a card first'
                      : `Book pickup of ${all.length} ${all.length === 1 ? 'thing' : 'things'}`}
                </Text>
              )}
            </Pressable>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.paper,
  },
  h1: { marginTop: 8, fontFamily: type.heading, fontSize: 32, lineHeight: 36, color: colors.ink },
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
});
