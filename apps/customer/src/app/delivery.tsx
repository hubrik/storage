// Have whole bins brought to the door, for one price: which bins, the day and the address. Once
// booked, this shows the delivery.
import {
  ActionError,
  binTitle,
  bookDelivery,
  cancelDelivery,
  DELIVERY_AT_THE_DOOR,
  deliveryLeft,
  deliveryPriceLine,
  getBinsToDeliver,
  getLastAddress,
  getMyOpenDelivery,
  getPickupDates,
  listSites,
  needsCard,
  pickupDaysToOffer,
  siteLabel,
  thingsLine,
  type BinToDeliver,
  type Delivery,
  type Site,
} from '@storage/api';
import { dayName, firstName, formatCents } from '@storage/core';
import { radii, touch } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { BackScreen, SectionTitle } from '@/components/back-screen';
import { Confirm } from '@/components/confirm';
import { LineIcon } from '@/components/line-icon';
import { Button, Outcome } from '@/components/primitives';
import { WhoseThings } from '@/components/whose-things';
import { addCard, NO_CARD_YET } from '@/lib/card';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { useTeams } from '@/lib/teams';
import { themedStyles, useColors } from '@/lib/theme';

/** What went wrong, shown next to the part it is about. */
type Problem = { where: 'bins' | 'day' | 'address' | 'card' | 'book' | 'cancel'; text: string };

/** One for each person, so that nothing filled in for one is booked for another. */
export default function DeliveryScreen() {
  const { bin } = useLocalSearchParams<{ bin?: string }>();
  const { ownerId, name, everything } = useTeams().current;
  const styles = useStyles();
  if (name && !everything) {
    return (
      <BackScreen title="Delivery">
        <WhoseThings />
        <Text style={styles.text}>
          {name} shared only some places with you, so their deliveries are not shown here.
        </Text>
      </BackScreen>
    );
  }
  return <DeliveryOf key={ownerId} bin={bin} />;
}

function DeliveryOf({ bin }: { bin?: string }) {
  const colors = useColors();
  const styles = useStyles();
  const { ownerId, name: owner, canManage } = useTeams().current;
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Delivery | null>(null);
  const [bins, setBins] = useState<BinToDeliver[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [chosen, setChosen] = useState<string[]>(bin ? [bin] : []);
  const [dates, setDates] = useState<{ siteId: string; days: string[] }>();
  const [date, setDate] = useState<string>();
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [cardFirst, setCardFirst] = useState(false);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [notice, setNotice] = useState<string>();
  // One for this form, so that a second try after a lost answer does not book twice.
  const deliveryId = useRef<string>(undefined);

  const load = useCallback(async () => {
    if (!ownerId) return;
    try {
      const [delivery, list, all, last, noCard] = await Promise.all([
        getMyOpenDelivery(supabase, ownerId),
        getBinsToDeliver(supabase, ownerId),
        listSites(supabase),
        getLastAddress(supabase, ownerId).catch(() => null),
        // Only the owner can see and add their card. The database checks it when booking.
        owner ? false : needsCard(supabase, ownerId),
      ]);
      setOpen(delivery);
      setBins(list);
      setSites(all);
      setCardFirst(noCard);
      setAddress((now) => now || (last ?? ''));
      setChosen((now) => {
        const there = now.filter((id) => list.some((b) => b.id === id));
        // One bin needs no choosing.
        return there.length === 0 && list.length === 1 ? [list[0]!.id] : there;
      });
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [ownerId, owner]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const picked = bins.filter((b) => chosen.includes(b.id));
  // A trip starts at one place. Until a bin is chosen, the days of the first one show.
  const siteId = (picked[0] ?? bins[0])?.site_id;
  const site = sites.find((s) => s.id === siteId);
  useEffect(() => {
    if (!site) return;
    let gone = false;
    getPickupDates(supabase, site.id, pickupDaysToOffer(site))
      .then((days) => {
        if (gone) return;
        setDates({ siteId: site.id, days });
        setDate((now) => (now && days.includes(now) ? now : undefined));
      })
      .catch(() => {
        if (!gone) setProblem({ where: 'day', text: 'Could not load the days. Open this again.' });
      });
    return () => {
      gone = true;
    };
  }, [site]);
  const days = dates && dates.siteId === siteId ? dates.days : undefined;

  const price = (picked[0] ?? bins[0])?.price_cents ?? 0;
  const solved = (where: Problem['where']) =>
    setProblem((was) => (was?.where === where ? undefined : was));

  function toggle(one: BinToDeliver) {
    solved('bins');
    setChosen((now) =>
      now.includes(one.id)
        ? now.filter((id) => id !== one.id)
        : // Bins at another place go on another trip.
          [...now.filter((id) => bins.find((b) => b.id === id)?.site_id === one.site_id), one.id],
    );
  }

  async function book() {
    setNotice(undefined);
    if (picked.length === 0) return setProblem({ where: 'bins', text: 'Pick at least one bin.' });
    if (!date) return setProblem({ where: 'day', text: 'Pick a day.' });
    if (address.trim().length < 5)
      return setProblem({ where: 'address', text: 'Add your street address.' });
    setBusy(true);
    setProblem(undefined);
    deliveryId.current ??= Crypto.randomUUID();
    try {
      await bookDelivery(supabase, {
        deliveryId: deliveryId.current,
        binIds: picked.map((b) => b.id),
        date,
        address,
        notes,
        ownerId: owner ? ownerId : undefined,
      });
      deliveryId.current = undefined;
      setNotice(`Booked for ${dayName(date)}.`);
      setChosen([]);
      await load();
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

  async function saveCard() {
    if (!ownerId) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const missing = await addCard(ownerId);
      setCardFirst(missing);
      if (missing) setProblem({ where: 'card', text: NO_CARD_YET });
    } catch (e) {
      setProblem({ where: 'card', text: plainError(e, 'Could not open the card page.') });
    } finally {
      setBusy(false);
    }
  }

  async function cancel(delivery: Delivery) {
    setBusy(true);
    setProblem(undefined);
    setNotice(undefined);
    try {
      await cancelDelivery(supabase, delivery.id);
      setNotice('Delivery cancelled. Everything stays stored.');
      await load();
    } catch (e) {
      setProblem({ where: 'cancel', text: plainError(e) });
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }

  const problemAt = (where: Problem['where']) =>
    problem?.where === where && <Outcome text={problem.text} />;
  const theirs = owner ? `${firstName(owner)}’s` : 'Your';
  const door = owner ? 'their' : 'your';

  return (
    <BackScreen
      title={open || !canManage ? `${theirs} delivery` : 'Have a bin delivered'}
      loading={loading}
      problem={failed ? 'Could not load this.' : undefined}
      onReload={load}
    >
      <WhoseThings />
      {notice && <Outcome ok text={notice} />}
      {open ? (
        <>
          <Text style={styles.lede}>
            {dayName(open.delivery_date)} · {open.address}
          </Text>
          <Text style={styles.text}>{DELIVERY_AT_THE_DOOR}</Text>
          {open.bins.map((b) => (
            <View key={b.location_id} style={styles.bin}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{binTitle(b)}</Text>
                <Text style={styles.small}>
                  {b.loaded_at ? 'In the van' : `Comes on ${dayName(open.delivery_date)}`}
                </Text>
              </View>
            </View>
          ))}
          {open.price_cents > 0 && (
            <Text style={styles.text}>
              {formatCents(open.price_cents)} for the delivery, on {door} monthly bill once we have
              been.
            </Text>
          )}
          {problemAt('cancel')}
          {deliveryLeft(open) ? (
            <Text style={styles.text}>It is on its way, so it cannot be cancelled here.</Text>
          ) : asking ? (
            <Confirm
              question={`Cancel the delivery on ${dayName(open.delivery_date)}?`}
              detail="Everything stays stored, and there is no charge."
              yes="Yes, cancel it"
              no="Keep it"
              busy={busy}
              onYes={() => void cancel(open)}
              onNo={() => setAsking(false)}
            />
          ) : (
            canManage && (
              <Button
                label="Cancel this delivery"
                variant="secondary"
                onPress={() => setAsking(true)}
              />
            )
          )}
        </>
      ) : !canManage ? (
        <Text style={styles.text}>No delivery is booked. {owner} can book one.</Text>
      ) : bins.length === 0 ? (
        <Text style={styles.text}>
          Nothing of {owner ? 'theirs' : 'yours'} is in a bin that we can bring right now.
        </Text>
      ) : (
        <>
          <Text style={styles.text}>
            We bring whole bins from storage to {door} door. Things in them that are for sale come
            off sale.
          </Text>

          <SectionTitle>Which bins?</SectionTitle>
          {bins.map((b, i) => {
            const on = chosen.includes(b.id);
            const at = sites.find((s) => s.id === b.site_id);
            const several = bins.some((other) => other.site_id !== b.site_id);
            return (
              <View key={b.id} style={{ gap: 8 }}>
                {several && at && bins[i - 1]?.site_id !== b.site_id && (
                  <Text style={styles.small}>{siteLabel(at, sites)}</Text>
                )}
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel={`${binTitle(b)}: ${thingsLine(b.things)}`}
                  aria-checked={on}
                  onPress={() => toggle(b)}
                  style={[styles.bin, on && styles.binOn]}
                >
                  <View style={[styles.box, on && styles.boxOn]}>
                    {on && <LineIcon name="check" size={18} color={colors.white} />}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{binTitle(b)}</Text>
                    <Text style={styles.small}>{thingsLine(b.things)}</Text>
                    {b.sold > 0 && (
                      <Text style={styles.small}>
                        {b.sold === 1 ? '1 sold thing stays' : `${b.sold} sold things stay`} with us
                        for the buyer
                      </Text>
                    )}
                  </View>
                </Pressable>
              </View>
            );
          })}
          {problemAt('bins')}

          <SectionTitle>Day</SectionTitle>
          {!days ? (
            <ActivityIndicator color={colors.green} />
          ) : days.length === 0 ? (
            <Text style={styles.text}>No days are open right now.</Text>
          ) : (
            <View style={styles.wrap} accessibilityRole="radiogroup">
              {days.map((d) => (
                <Pressable
                  key={d}
                  accessibilityRole="radio"
                  aria-checked={date === d}
                  onPress={() => {
                    setDate(d);
                    solved('day');
                  }}
                  style={[styles.chip, date === d && styles.chipOn]}
                >
                  <Text style={[styles.chipText, date === d && { color: colors.white }]}>
                    {dayName(d)}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
          {problemAt('day')}

          <SectionTitle>Address</SectionTitle>
          <TextInput
            accessibilityLabel="Street address"
            value={address}
            onChangeText={(text) => {
              setAddress(text);
              solved('address');
            }}
            maxLength={300}
            placeholder="Street address and city"
            placeholderTextColor={colors.muted}
            style={styles.input}
            autoComplete="street-address"
          />
          {problemAt('address')}

          <SectionTitle>Anything the driver should know?</SectionTitle>
          <TextInput
            accessibilityLabel="Notes for the driver"
            value={notes}
            onChangeText={setNotes}
            maxLength={1000}
            placeholder="Optional, e.g. stairs, or where to ring"
            placeholderTextColor={colors.muted}
            style={styles.input}
          />

          {cardFirst && (
            <>
              <SectionTitle>Card for your bill</SectionTitle>
              <Text style={styles.text}>
                Save a card first. Nothing is charged now. On the first of each month we charge what
                your sales do not cover.
              </Text>
              {problemAt('card')}
              <Button
                label="Add a card"
                variant="secondary"
                busy={busy}
                onPress={() => void saveCard()}
              />
            </>
          )}

          <Text style={[styles.text, { marginTop: 8 }]}>{deliveryPriceLine(price, owner)}</Text>
          <Text style={styles.text}>{DELIVERY_AT_THE_DOOR}</Text>
          {problemAt('book')}
          {!cardFirst && (
            <Button
              label={
                picked.length === 0
                  ? 'Pick a bin first'
                  : `Book delivery of ${picked.length === 1 ? binTitle(picked[0]!) : `${picked.length} bins`}${price > 0 ? ` for ${formatCents(price)}` : ''}`
              }
              busy={busy}
              onPress={() => void book()}
            />
          )}
        </>
      )}
    </BackScreen>
  );
}

const useStyles = themedStyles((colors) => ({
  lede: { fontFamily: type.semibold, fontSize: 16, lineHeight: 23, color: colors.ink },
  text: { fontFamily: type.body, fontSize: 15, lineHeight: 21, color: colors.inkSoft },
  small: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  name: { fontFamily: type.semibold, fontSize: 16, lineHeight: 22, color: colors.ink },
  bin: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  binOn: { borderColor: colors.green, backgroundColor: colors.greenTint },
  box: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  boxOn: { borderColor: colors.green, backgroundColor: colors.green },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: touch.min,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  chipOn: { borderColor: colors.ink, backgroundColor: colors.ink },
  chipText: { fontFamily: type.semibold, fontSize: 14, color: colors.ink },
  input: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    fontFamily: type.body,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.white,
  },
}));
