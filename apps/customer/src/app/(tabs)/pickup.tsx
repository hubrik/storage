// Book a pickup: the day, the address, and a list of things. Then add photos while waiting.
import {
  bookPickup,
  cancelPickup,
  getMyOpenPickup,
  getPickupDates,
  photoUrls,
  type Pickup,
} from '@storage/api';
import { SIZE_LABELS, type SizeCategory } from '@storage/core';
import { colors, radii, touch } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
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
import { type } from '@/lib/fonts';
import { pickAndUpload } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Thing = { id: string; title: string; size?: SizeCategory };
const SIZES: SizeCategory[] = ['small', 'medium', 'large', 'oversized'];

const dayName = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-CA', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });

export default function BookPickup() {
  const userId = useSession().session?.user.id;
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<Pickup | null>(null);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [dates, setDates] = useState<string[]>([]);
  const [date, setDate] = useState<string>();
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [things, setThings] = useState<Thing[]>([]);
  const [draft, setDraft] = useState('');
  const [draftSize, setDraftSize] = useState<SizeCategory>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      const [pickup, days] = await Promise.all([
        getMyOpenPickup(supabase, userId),
        getPickupDates(supabase),
      ]);
      setOpen(pickup);
      setDates(days);
      if (pickup) {
        const paths = pickup.pickup_items.flatMap(({ item }) =>
          item.photos.map((p) => p.storage_path),
        );
        setPhotos(await photoUrls(supabase, paths).catch(() => ({})));
      }
    } catch {
      setError('Could not load pickups. Pull down to try again.');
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

  function addThing() {
    if (!draft.trim()) return;
    setThings((t) => [...t, { id: Crypto.randomUUID(), title: draft.trim(), size: draftSize }]);
    setDraft('');
    setDraftSize(undefined);
  }

  async function book() {
    if (!date) return setError('Pick a day.');
    setBusy(true);
    setError(undefined);
    try {
      await bookPickup(supabase, { pickupId: Crypto.randomUUID(), date, address, notes, things });
      setThings([]);
      setNotice(`Booked for ${dayName(date)}. Add photos below if you like.`);
      await load();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message.startsWith('[')
            ? 'Check the address and your list.'
            : e.message
          : 'That did not work.',
      );
    } finally {
      setBusy(false);
    }
  }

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
        contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
      >
        <Text accessibilityRole="header" style={styles.h1}>
          {open ? 'Your pickup' : 'Book a pickup'}
        </Text>
        {notice && (
          <Text accessibilityRole="alert" style={styles.notice}>
            {notice}
          </Text>
        )}
        {error && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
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
                  </View>
                  {!photo && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Add photo of ${item.title ?? 'this thing'}`}
                      onPress={() =>
                        void pickAndUpload(item.id, 'library')
                          .then(() => load())
                          .catch((e: unknown) =>
                            setError(e instanceof Error ? e.message : 'The photo did not upload.'),
                          )
                      }
                      style={styles.smallButton}
                    >
                      <Text style={styles.smallButtonText}>Add photo</Text>
                    </Pressable>
                  )}
                </View>
              );
            })}
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setBusy(true);
                cancelPickup(supabase, open.id)
                  .then(() => {
                    setNotice('Pickup cancelled. Your list is kept for next time.');
                    return load();
                  })
                  .catch((e: unknown) =>
                    setError(e instanceof Error ? e.message : 'That did not work.'),
                  )
                  .finally(() => setBusy(false));
              }}
              style={[styles.secondary, { marginTop: 20 }]}
            >
              <Text style={styles.secondaryText}>Cancel this pickup</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Text style={styles.lede}>
              We come to your door on pickup day, label everything and take it to the unit in
              Nelson.
            </Text>

            <Text style={styles.section}>Day</Text>
            <View style={styles.wrap}>
              {dates.map((d) => (
                <Pressable
                  key={d}
                  accessibilityRole="radio"
                  aria-checked={date === d}
                  onPress={() => setDate(d)}
                  style={[styles.chip, date === d && styles.chipOn]}
                >
                  <Text style={[styles.chipText, date === d && { color: colors.white }]}>
                    {dayName(d)}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.section}>Address</Text>
            <TextInput
              accessibilityLabel="Street address"
              value={address}
              onChangeText={setAddress}
              placeholder="Street address in Nelson"
              placeholderTextColor={colors.muted}
              style={styles.input}
              autoComplete="street-address"
            />
            <TextInput
              accessibilityLabel="Notes for the driver"
              value={notes}
              onChangeText={setNotes}
              placeholder="Notes for the driver (optional)"
              placeholderTextColor={colors.muted}
              style={[styles.input, { marginTop: 8 }]}
            />

            <Text style={styles.section}>What are we picking up?</Text>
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
                  onPress={() => setThings((all) => all.filter((x) => x.id !== t.id))}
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
              onSubmitEditing={addThing}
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
              onPress={addThing}
              style={[styles.secondary, { marginTop: 10 }]}
            >
              <Text style={styles.secondaryText}>Add to the list</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: busy || things.length === 0 }}
              disabled={busy || things.length === 0}
              onPress={() => void book()}
              style={[styles.primary, (busy || things.length === 0) && { opacity: 0.6 }]}
            >
              {busy ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={styles.primaryText}>
                  {things.length === 0
                    ? 'Add your things first'
                    : `Book pickup of ${things.length} ${things.length === 1 ? 'thing' : 'things'}`}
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
