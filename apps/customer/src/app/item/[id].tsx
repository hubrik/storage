// One item: photos, name and notes, and what should happen to it.
import {
  bookCollection,
  bringHome,
  getCollectionSlots,
  getMyBookings,
  getMyItem,
  itemDetailsSchema,
  photoUrls,
  sellerShare,
  sellItem,
  updateMyItem,
  withdrawItem,
  type CollectionBooking,
  type CollectionSlot,
  type MyItem,
} from '@storage/api';
import * as Crypto from 'expo-crypto';
import { formatCents, settingsSchema } from '@storage/core';
import { colors, radii, touch } from '@storage/ui';
import { router, useLocalSearchParams } from 'expo-router';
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
import Svg, { Path } from 'react-native-svg';
import { BoxIcon } from '@/components/item-icon';
import { type } from '@/lib/fonts';
import { pickAndUpload } from '@/lib/photos';
import { placeName, present } from '@/lib/present';
import { useSession } from '@/lib/session';
import { itemName } from '@/lib/stuff';
import { supabase } from '@/lib/supabase';

type Choice = 'stored' | 'for_sale' | 'home';
const STEP = 500;

const CHOICES: { key: Choice; label: string; icon: string; color: string; tint: string }[] = [
  {
    key: 'stored',
    label: 'Keep it stored',
    icon: 'M4 7l8-4 8 4v10l-8 4-8-4z M4 7l8 4 8-4 M12 11v10',
    color: colors.storedBlue,
    tint: colors.storedTint,
  },
  {
    key: 'for_sale',
    label: 'Sell it',
    icon: 'M3 12l9-9h8v8l-9 9z M15.5 7.5h.01',
    color: colors.saleOrange,
    tint: colors.saleTint,
  },
  {
    key: 'home',
    label: 'Bring it home',
    icon: 'M3 11l9-7 9 7 M5 10v10h14V10 M10 20v-5h4v5',
    color: colors.green,
    tint: colors.greenTint,
  },
];

export default function ItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [item, setItem] = useState<MyItem>();
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [commissionBps, setCommissionBps] = useState(3000);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [busy, setBusy] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [choice, setChoice] = useState<Choice>('stored');
  const [price, setPrice] = useState(5000);
  const [floor, setFloor] = useState(4000);
  const [slots, setSlots] = useState<CollectionSlot[]>([]);
  const [slot, setSlot] = useState<string>();
  const [booking, setBooking] = useState<CollectionBooking>();
  const userId = useSession().session?.user.id;

  const apply = useCallback((next: MyItem) => {
    setItem(next);
    setTitle(next.title ?? '');
    setDescription(next.description ?? '');
    setChoice(next.status === 'for_sale' ? 'for_sale' : 'stored');
    if (next.list_price) setPrice(next.list_price);
    if (next.floor_price) setFloor(next.floor_price);
    photoUrls(
      supabase,
      next.photos.map((p) => p.storage_path),
    )
      .then(setUrls)
      .catch(() => undefined);
  }, []);

  const load = useCallback(() => getMyItem(supabase, id).then(apply), [id, apply]);

  useEffect(() => {
    getCollectionSlots(supabase)
      .then(setSlots)
      .catch(() => undefined);
    if (userId) {
      getMyBookings(supabase, userId)
        .then((all) => setBooking(all.find((b) => b.items.some((i) => i.item_id === id))))
        .catch(() => undefined);
    }
    getMyItem(supabase, id)
      .then(apply)
      .catch(() => setError('Could not open this item.'));
    supabase
      .from('settings')
      .select('commission_rate_bps')
      .single()
      .then(({ data }) => {
        const parsed = settingsSchema.pick({ commission_rate_bps: true }).safeParse(data);
        if (parsed.success) setCommissionBps(parsed.data.commission_rate_bps);
      });
  }, [id, apply, userId]);

  async function run(action: () => Promise<void>, done: string, close = true) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
      setNotice(done);
      if (close) router.back();
      else await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!item) {
    return (
      <SafeAreaView style={styles.center}>
        {error ? (
          <Text style={styles.error}>{error}</Text>
        ) : (
          <ActivityIndicator color={colors.green} />
        )}
      </SafeAreaView>
    );
  }

  const p = present(item);
  const changeable = ['stored', 'for_sale'].includes(item.status);
  const editable = !['sold', 'handed_over', 'returned'].includes(item.status);
  const detailsChanged =
    title.trim() !== (item.title ?? '') || description.trim() !== (item.description ?? '');

  async function confirm() {
    if (!item) return;
    const name = itemName({ title: title || item.title });
    if (choice === 'for_sale') {
      await run(
        async () => {
          if (detailsChanged) await updateMyItem(supabase, item.id, { title, description });
          await sellItem(supabase, item.id, {
            listPrice: price,
            floorPrice: Math.min(floor, price),
          });
        },
        `${name} is for sale at ${formatCents(price)}.`,
      );
    } else if (choice === 'home') {
      const chosen = slots.find((sl) => sl.id === slot);
      if (chosen) {
        await run(
          () =>
            bookCollection(supabase, {
              bookingId: Crypto.randomUUID(),
              windowId: chosen.id,
              itemIds: [item.id],
            }),
          `Booked: collect ${name} ${slotName(chosen)}.`,
        );
      } else {
        await run(
          () => bringHome(supabase, item.id),
          `We will get ${name} ready. Book a time to collect it when one opens.`,
        );
      }
    } else if (item.status === 'for_sale') {
      await run(() => withdrawItem(supabase, item.id), `${name} is off sale and stays stored.`);
    } else {
      router.back();
    }
  }

  let confirmLabel = 'Done';
  if (choice === 'for_sale')
    confirmLabel =
      item.status === 'for_sale'
        ? `Update price to ${formatCents(price)}`
        : `Sell it for ${formatCents(price)}`;
  if (choice === 'home') confirmLabel = slot ? 'Book this time' : 'Bring it home';
  if (choice === 'stored')
    confirmLabel = item.status === 'for_sale' ? 'Take it off sale' : 'Keep it stored';

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: colors.white }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <View style={[styles.thumb, { backgroundColor: p.bg }]}>
            {item.photos[0] && urls[item.photos[0].storage_path] ? (
              <Image
                source={{ uri: urls[item.photos[0].storage_path] }}
                style={StyleSheet.absoluteFill}
              />
            ) : (
              <BoxIcon size={40} color={p.fg} />
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={styles.h2}>
              {itemName(item)}
            </Text>
            {placeName(item) && <Text style={styles.small}>{placeName(item)}</Text>}
            <Text style={[styles.status, { color: p.fg }]}>{p.label}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={() => router.back()}
            style={styles.close}
          >
            <Svg
              width={18}
              height={18}
              viewBox="0 0 24 24"
              fill="none"
              stroke={colors.ink}
              strokeWidth={2}
              strokeLinecap="round"
            >
              <Path d="M6 6l12 12 M18 6L6 18" />
            </Svg>
          </Pressable>
        </View>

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

        {(item.status === 'sold' || item.status === 'handed_over') && (
          <Text style={styles.soldNote}>
            Sold{item.list_price != null ? ` for ${formatCents(item.list_price)}` : ''}. After the{' '}
            {commissionBps / 100}% selling fee,{' '}
            {item.list_price != null
              ? formatCents(sellerShare(item.list_price, commissionBps))
              : 'your share'}{' '}
            comes off your bill.
          </Text>
        )}
        {(item.status === 'return_requested' || item.status === 'ready') && (
          <View style={styles.homeBox}>
            <Text style={styles.homeText}>
              {item.status === 'ready'
                ? 'Ready to collect at the unit.'
                : 'Coming home. We are getting it ready.'}
              {booking ? ` Your time: ${slotName(booking.window)}.` : ' Pick a time to collect it.'}
            </Text>
            {!booking && (
              <>
                <SlotPicker slots={slots} value={slot} onChange={setSlot} />
                {slot && (
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() =>
                      void run(
                        () =>
                          bookCollection(supabase, {
                            bookingId: Crypto.randomUUID(),
                            windowId: slot,
                            itemIds: [item.id],
                          }),
                        'Booked. See you then.',
                      )
                    }
                    style={styles.primary}
                  >
                    <Text style={styles.primaryText}>Book this time</Text>
                  </Pressable>
                )}
              </>
            )}
          </View>
        )}

        <Text style={styles.section}>Photos</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8 }}
        >
          {item.photos.map((ph) =>
            urls[ph.storage_path] ? (
              <Image
                key={ph.id}
                source={{ uri: urls[ph.storage_path] }}
                style={styles.photo}
                accessibilityLabel={`Photo of ${itemName(item)}`}
              />
            ) : null,
          )}
          {editable && (
            <>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  void run(
                    async () => void (await pickAndUpload(item.id, 'camera')),
                    'Photo added.',
                    false,
                  )
                }
                style={styles.addPhoto}
              >
                <Text style={styles.addPhotoText}>Take a photo</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  void run(
                    async () => void (await pickAndUpload(item.id, 'library')),
                    'Photo added.',
                    false,
                  )
                }
                style={styles.addPhoto}
              >
                <Text style={styles.addPhotoText}>Add from photos</Text>
              </Pressable>
            </>
          )}
        </ScrollView>

        {editable && (
          <>
            <Text style={styles.section}>About it</Text>
            <Text style={styles.label} nativeID="name-label">
              Name
            </Text>
            <TextInput
              accessibilityLabelledBy="name-label"
              accessibilityLabel="Name"
              value={title}
              onChangeText={setTitle}
              placeholder="What is it?"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />
            <Text style={[styles.label, { marginTop: 12 }]} nativeID="notes-label">
              Notes for buyers
            </Text>
            <TextInput
              accessibilityLabelledBy="notes-label"
              accessibilityLabel="Notes for buyers"
              value={description}
              onChangeText={setDescription}
              placeholder="Size, condition, anything a buyer should know"
              placeholderTextColor={colors.muted}
              multiline
              style={[styles.input, { minHeight: 96, textAlignVertical: 'top', paddingTop: 12 }]}
            />
            {detailsChanged && choice !== 'for_sale' && (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const parsed = itemDetailsSchema.safeParse({ title, description });
                  if (!parsed.success) {
                    setError(parsed.error.issues[0]?.message);
                    return;
                  }
                  void run(() => updateMyItem(supabase, item.id, parsed.data), 'Saved.', false);
                }}
                style={[styles.secondary, { marginTop: 12 }]}
              >
                <Text style={styles.secondaryText}>Save name and notes</Text>
              </Pressable>
            )}
          </>
        )}

        {changeable && (
          <>
            <Text style={styles.section}>What should happen to it?</Text>
            <View style={{ gap: 8 }} accessibilityRole="radiogroup">
              {CHOICES.map((c) => {
                const on = choice === c.key;
                const sub =
                  c.key === 'stored'
                    ? placeName(item)
                      ? `Stays in ${placeName(item)}`
                      : 'Stays at the unit'
                    : c.key === 'for_sale'
                      ? 'We list it for you'
                      : 'Collect it at the unit';
                return (
                  <Pressable
                    key={c.key}
                    accessibilityRole="radio"
                    aria-checked={on}
                    onPress={() => setChoice(c.key)}
                    style={[
                      styles.choice,
                      {
                        borderColor: on ? c.color : colors.border,
                        backgroundColor: on ? c.tint : colors.white,
                      },
                    ]}
                  >
                    <Svg
                      width={24}
                      height={24}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke={c.color}
                      strokeWidth={1.8}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <Path d={c.icon} />
                    </Svg>
                    <View>
                      <Text style={styles.choiceLabel}>{c.label}</Text>
                      <Text style={styles.choiceSub}>{sub}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            {choice === 'for_sale' && (
              <View style={styles.sellBox}>
                <Stepper
                  label="Your price"
                  value={price}
                  onChange={(v) => {
                    setPrice(v);
                    if (floor > v) setFloor(v);
                  }}
                  big
                />
                <Text style={styles.youGet}>
                  You get {formatCents(sellerShare(price, commissionBps))} after the{' '}
                  {commissionBps / 100}% selling fee
                </Text>
                <Stepper
                  label="Lowest price you would take"
                  value={Math.min(floor, price)}
                  max={price}
                  onChange={setFloor}
                />
                <Text style={styles.choiceSub}>
                  We never sell for less than this. Your share comes off your bill first, then goes
                  to you.
                </Text>
              </View>
            )}
            {choice === 'home' && (
              <View style={[styles.sellBox, { backgroundColor: colors.greenWash }]}>
                <Text style={styles.choiceSub}>
                  Pick a time to collect it at the unit. We have it ready on the collection shelf.
                </Text>
                <SlotPicker slots={slots} value={slot} onChange={setSlot} />
              </View>
            )}

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ busy, disabled: busy }}
              disabled={busy}
              onPress={() => void confirm()}
              style={styles.primary}
            >
              {busy ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={styles.primaryText}>{confirmLabel}</Text>
              )}
            </Pressable>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function slotName(w: { starts_at: string; ends_at: string }): string {
  const tz = 'America/Vancouver';
  const day = new Date(w.starts_at).toLocaleDateString('en-CA', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: tz,
  });
  const t = (iso: string) =>
    new Date(iso).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', timeZone: tz });
  return `${day}, ${t(w.starts_at)}–${t(w.ends_at)}`;
}

function SlotPicker({
  slots,
  value,
  onChange,
}: {
  slots: CollectionSlot[];
  value?: string;
  onChange: (id: string) => void;
}) {
  if (slots.length === 0) {
    return (
      <Text style={styles.choiceSub}>No collection times are open yet. We will let you know.</Text>
    );
  }
  return (
    <View style={{ gap: 8 }} accessibilityRole="radiogroup">
      {slots.map((s) => {
        const full = s.spots_left <= 0;
        const on = value === s.id;
        return (
          <Pressable
            key={s.id}
            accessibilityRole="radio"
            aria-checked={on}
            aria-disabled={full}
            disabled={full}
            onPress={() => onChange(s.id)}
            style={[
              styles.slot,
              on && { borderColor: colors.green, backgroundColor: colors.white },
              full && { opacity: 0.6 },
            ]}
          >
            <Text style={styles.choiceLabel}>{slotName(s)}</Text>
            <Text style={styles.choiceSub}>
              {full ? 'Full' : `${s.spots_left} ${s.spots_left === 1 ? 'spot' : 'spots'} left`}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Stepper({
  label,
  value,
  onChange,
  max,
  big,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  max?: number;
  big?: boolean;
}) {
  const down = () => onChange(Math.max(STEP, value - STEP));
  const up = () => onChange(max != null ? Math.min(max, value + STEP) : value + STEP);
  return (
    <View style={styles.stepper} accessible={false}>
      <View>
        <Text style={styles.small}>{label}</Text>
        <Text style={big ? styles.bigPrice : styles.price}>{formatCents(value)}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Lower ${label.toLowerCase()} by $5`}
          onPress={down}
          style={styles.round}
        >
          <Text style={styles.roundText}>−</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Raise ${label.toLowerCase()} by $5`}
          onPress={up}
          style={styles.round}
        >
          <Text style={styles.roundText}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
  },
  header: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  thumb: {
    width: 72,
    height: 72,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  h2: { fontFamily: type.heading, fontSize: 22, lineHeight: 26, color: colors.ink },
  small: { marginTop: 4, fontFamily: type.body, fontSize: 13, color: colors.muted },
  status: { marginTop: 2, fontFamily: type.semibold, fontSize: 13 },
  close: {
    width: touch.min,
    height: touch.min,
    borderRadius: touch.min / 2,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
  soldNote: {
    marginTop: 18,
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#E1F0E8',
    color: colors.greenDark,
    fontFamily: type.body,
    fontSize: 14,
    lineHeight: 20,
  },
  homeBox: {
    marginTop: 18,
    padding: 14,
    borderRadius: 14,
    backgroundColor: colors.greenWash,
    gap: 10,
  },
  homeText: { color: colors.greenDark, fontFamily: type.body, fontSize: 14, lineHeight: 20 },
  slot: {
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.white,
    justifyContent: 'center',
  },
  homeNote: {
    marginTop: 18,
    padding: 14,
    borderRadius: 14,
    backgroundColor: colors.greenWash,
    color: colors.greenDark,
    fontFamily: type.body,
    fontSize: 14,
    lineHeight: 20,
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
  photo: { width: 112, height: 112, borderRadius: radii.md },
  addPhoto: {
    width: 112,
    height: 112,
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
  },
  addPhotoText: {
    fontFamily: type.semibold,
    fontSize: 13,
    textAlign: 'center',
    color: colors.green,
  },
  label: { fontFamily: type.semibold, fontSize: 14, color: colors.ink, marginBottom: 6 },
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
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 2,
  },
  choiceLabel: { fontFamily: type.semibold, fontSize: 15, color: colors.ink },
  choiceSub: { fontFamily: type.body, fontSize: 13, lineHeight: 18, color: colors.muted },
  sellBox: {
    marginTop: 16,
    padding: 14,
    borderRadius: 14,
    backgroundColor: colors.saleWash,
    gap: 10,
  },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bigPrice: { fontFamily: type.heading, fontSize: 28, color: colors.ink },
  price: { fontFamily: type.heading, fontSize: 20, color: colors.ink },
  youGet: { fontFamily: type.semibold, fontSize: 14, color: colors.green },
  round: {
    width: touch.min,
    height: touch.min,
    borderRadius: touch.min / 2,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundText: { fontSize: 22, color: colors.ink },
  primary: {
    marginTop: 18,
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
  },
  secondaryText: { fontFamily: type.semibold, fontSize: 15, color: colors.ink },
});
