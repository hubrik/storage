// Send things to storage: the day and the address when we pick them up, or the time when they bring
// them, and roughly what there is, by tapping. Then add photos while waiting.
import {
  ActionError,
  bookDropOff,
  bookPickup,
  cancelPickup,
  collectAt,
  getLastPickupAddress,
  getMyOpenPickup,
  getPickupDates,
  getPickupPrice,
  getVisitTimes,
  listMyItems,
  listSites,
  needsCard,
  photoUrls,
  pickupOwnThing,
  pickupDaysToOffer,
  pickupPriceLine,
  pickupWhen,
  setAiChoices,
  siteLabel,
  thingsToCollect,
  type CollectionSlot,
  type Pickup,
  type Site,
} from '@storage/api';
import {
  addOne,
  AI_HELP,
  count,
  dayName,
  firstName,
  formatCents,
  lastOf,
  MAX_PICKUP_THINGS,
  namedThings,
  OFFICE_TZ,
  SIZE_LABELS,
  windowLabel,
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
import { BackScreen } from '@/components/back-screen';
import { CheckRow } from '@/components/check-row';
import { Confirm } from '@/components/confirm';
import { PickupChoices } from '@/components/pickup-choices';
import { TimeChoices } from '@/components/time-choices';
import { AgreementFirst } from '@/components/legal-button';
import { WhoseThings } from '@/components/whose-things';
import { addCard as saveCard, NO_CARD_YET } from '@/lib/card';
import { type } from '@/lib/fonts';
import { pickAndUpload } from '@/lib/photos';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useTeams } from '@/lib/teams';
import { getToBook, setToBook } from '@/lib/to-book';
import { themedStyles, useColors } from '@/lib/theme';

/** What went wrong, shown next to the part it is about. */
type Problem = {
  where:
    | 'load'
    | 'site'
    | 'day'
    | 'address'
    | 'things'
    | 'card'
    | 'book'
    | 'cancel'
    | { photoOf: string };
  text: string;
};

const onlyOne = (sites: Site[]) => (sites.length === 1 ? sites[0] : undefined);

type Offer = { days: string[]; times: CollectionSlot[]; price: number };
const NOTHING: Offer = { days: [], times: [], price: 0 };

/** The days we come and what that costs, or the times they can come to us, which is free. */
async function offerAt(site: Site | undefined, dropOff: boolean): Promise<Offer> {
  if (!site) return NOTHING;
  if (dropOff) return { ...NOTHING, times: await getVisitTimes(supabase, site.id) };
  const [days, price] = await Promise.all([
    getPickupDates(supabase, site.id, pickupDaysToOffer(site)),
    getPickupPrice(supabase, site.id),
  ]);
  return { ...NOTHING, days, price };
}

/** One for each person, so that nothing filled in for one is booked for another. */
export function BookIn({
  dropOff = false,
  withList = false,
}: {
  dropOff?: boolean;
  /** With what they listed under Add stuff. */
  withList?: boolean;
}) {
  const styles = useStyles();
  const { key, name, everything } = useTeams().current;
  if (name && !everything) {
    return (
      <BackScreen title={dropOff ? 'Drop-off' : 'Pickups'}>
        <WhoseThings />
        <Text style={styles.lede}>
          You see only some of what {name} has, so their pickups and drop-offs are not shown here.
        </Text>
      </BackScreen>
    );
  }
  return <Booking key={key} dropOff={dropOff} withList={withList} />;
}

function Booking({ dropOff, withList }: { dropOff: boolean; withList: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const { ownerId, name: owner, team, canManage } = useTeams().current;
  const { profile, refreshProfile } = useSession();
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<Pickup | null>(null);
  const [openSite, setOpenSite] = useState<Site>();
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [sites, setSites] = useState<Site[]>([]);
  const [siteId, setSiteId] = useState<string>();
  /** Undefined while it loads. */
  const [offer, setOffer] = useState<Offer>();
  /** The day we come, or the time they come. */
  const [when, setWhen] = useState<string>();
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [listed, setListed] = useState(() => (withList ? getToBook() : undefined));
  const [things, setThings] = useState<PickupThing[]>(listed?.things ?? []);
  /** May our team use AI on photos of these. Undefined: as they said before. */
  const [aiTeam, setAiTeam] = useState<boolean>();
  const [cardFirst, setCardFirst] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [asking, setAsking] = useState(false);
  /** The storage agreement is open, and booking goes on once it is accepted. */
  const [agreeing, setAgreeing] = useState(false);
  const [kept, setKept] = useState<string[]>([]);
  /** Listed at home, but not on this pickup: it is booked already, or full. */
  const [later, setLater] = useState(0);
  // Taken off the list by the customer: not offered again, unless they want one more after all.
  const takenOff = useRef(new Map<string, PickupThing>());
  const addressOffered = useRef(false);
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  /** How far down each one is. */
  const tops = useRef({ site: 0, day: 0, address: 0 });
  const asked = useRef<string>(undefined);
  const [notice, setNotice] = useState<string>();

  const load = useCallback(async () => {
    if (!ownerId) return;
    try {
      const [pickup, mine, all, noCard] = await Promise.all([
        getMyOpenPickup(supabase, ownerId),
        listMyItems(supabase, ownerId),
        listSites(supabase),
        // Only the owner can see and add their card. The database checks it when booking.
        owner ? false : needsCard(supabase, ownerId),
      ]);
      setCardFirst(noCard);
      const offered = dropOff ? all : all.filter((s) => s.pickup_weekdays.length > 0);
      // One place needs no choosing; with several, keep what was chosen.
      const at = offered.find((s) => s.id === asked.current) ?? onlyOne(offered);
      asked.current = at?.id;
      const there = await offerAt(at, dropOff);
      setOpen(pickup);
      setOpenSite(all.find((s) => s.id === pickup?.site_id));
      setSites(offered);
      // Another place may have been tapped while these loaded.
      if (asked.current === at?.id) {
        setSiteId(at?.id);
        setOffer(there);
      }
      if (pickup) {
        const paths = pickup.pickup_items.flatMap(({ item }) =>
          item.photos.map((p) => p.storage_path),
        );
        setPhotos(await photoUrls(supabase, paths).catch(() => ({})));
        setLater(mine.filter((i) => i.to_storage_at).length);
      } else {
        const lastAddress = addressOffered.current
          ? null
          : await getLastPickupAddress(supabase, ownerId).catch(() => null);
        addressOffered.current = true;
        if (lastAddress) setAddress((now) => now || lastAddress);
        const waiting = thingsToCollect(mine).filter((t) => !takenOff.current.has(t.id));
        setKept(waiting.filter((t) => !t.fromHome).map((t) => t.id));
        setThings((now) => {
          // Something from home may have come off the list on its own page since.
          const chosen = now.filter((t) => !t.fromHome && !waiting.some((w) => w.id === t.id));
          return [...waiting.slice(0, MAX_PICKUP_THINGS - chosen.length), ...chosen];
        });
        setLater(Math.max(0, waiting.length - MAX_PICKUP_THINGS));
      }
      setProblem((was) => (was?.where === 'load' ? undefined : was));
    } catch {
      setProblem({ where: 'load', text: 'Could not load your bookings.' });
    } finally {
      setLoading(false);
    }
  }, [ownerId, owner, dropOff]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  function choose(dayOrTime: string) {
    setWhen(dayOrTime);
    setProblem((was) => (was?.where === 'day' ? undefined : was));
  }

  function more(choice: PickupChoice) {
    const id = Crypto.randomUUID();
    const off = [...takenOff.current.values()];
    setThings((now) => addOne(now, choice, off, () => id));
  }

  function takeOff(thing: PickupThing | undefined) {
    if (!thing) return;
    takenOff.current.set(thing.id, thing);
    setThings((now) => now.filter((t) => t.id !== thing.id));
    if (thing.fromHome) void keepHome(thing);
  }

  /** Off their list too, so that it is not offered for the next pickup. */
  async function keepHome(thing: PickupThing) {
    setProblem(undefined);
    try {
      await pickupOwnThing(supabase, thing.id, false);
    } catch (e) {
      setThings((now) => [thing, ...now]);
      setProblem({ where: 'things', text: plainError(e, `Could not take off ${thing.title}.`) });
    } finally {
      takenOff.current.delete(thing.id);
    }
  }

  async function chooseSite(id: string) {
    asked.current = id;
    setSiteId(id);
    setWhen(undefined);
    setOffer(undefined);
    setProblem((was) => (was?.where === 'site' || was?.where === 'day' ? undefined : was));
    try {
      const there = await offerAt(
        sites.find((s) => s.id === id),
        dropOff,
      );
      if (asked.current === id) setOffer(there);
    } catch {
      if (asked.current === id)
        setProblem({
          where: 'site',
          text: `Could not load the ${dropOff ? 'times' : 'pickup days'}. Tap it again.`,
        });
    }
  }

  function show(where: 'site' | 'day' | 'address', text: string) {
    setProblem({ where, text });
    list.current?.scrollTo({ y: Math.max(0, tops.current[where] - 12), animated: true });
  }

  // Times are on the clock of the place they come to.
  const timeZone = sites.find((s) => s.id === siteId)?.timezone ?? OFFICE_TZ;

  async function book() {
    setNotice(undefined);
    if (!siteId) return show('site', 'Pick the place closest to you.');
    if (!when) return show('day', dropOff ? 'Pick a time.' : 'Pick a day.');
    if (!dropOff && address.trim().length < 5) return show('address', 'Add your street address.');
    setBusy(true);
    setProblem(undefined);
    try {
      const both = {
        pickupId: Crypto.randomUUID(),
        notes,
        // What is new on it is the team's when it is booked from the team's list.
        things: things.map((t) => ({ ...t, shared: team !== null })),
        ownerId: owner ? ownerId : undefined,
      };
      if (!owner && aiTeam !== undefined && aiTeam !== profile?.ai_team) {
        await setAiChoices(supabase, { team: aiTeam });
        await refreshProfile();
      }
      const time = offer?.times.find((t) => t.id === when);
      if (dropOff) await bookDropOff(supabase, { ...both, windowId: when });
      else await bookPickup(supabase, { ...both, siteId, date: when, address });
      // Their photos were taken before there was anything to put them on.
      const unsent = (await listed?.booked(things.map((t) => t.id))) ?? 0;
      setToBook(undefined);
      setListed(undefined);
      setThings([]);
      takenOff.current.clear();
      setWhen(undefined);
      setNotice(
        `Booked for ${time ? windowLabel(time, timeZone) : dayName(when)}. ${
          unsent > 0
            ? `${count(unsent, 'photo')} did not go through. Add ${unsent === 1 ? 'it' : 'them'} again below.`
            : 'Add photos below if you like.'
        }`,
      );
      await load();
      list.current?.scrollTo({ y: 0, animated: true });
    } catch (e) {
      const hint = e instanceof ActionError ? e.hint : undefined;
      if (hint === 'no_card' && !owner) setCardFirst(true);
      // The first booking, or a new version since: they read and accept it now.
      if (hint === 'agreement' && !owner) return setAgreeing(true);
      setProblem({
        where: 'book',
        text:
          owner && hint === 'no_card'
            ? `${owner} has to add a card in their own app first.`
            : owner && hint === 'agreement'
              ? `${owner} has to accept the storage agreement first, in their own app under Account.`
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
      const missing = await saveCard(ownerId);
      setCardFirst(missing);
      if (missing) setProblem({ where: 'card', text: NO_CARD_YET });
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
      if (!pickup.window) setAddress((now) => now || pickup.address);
      setNotice(
        `${pickup.window ? 'Drop-off' : 'Pickup'} cancelled. Your list is kept below for next time.`,
      );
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
  const priceLine = dropOff
    ? `Dropping off is free. The fee for each bin or thing we take in goes on ${owner ? `${owner}’s` : 'your'} monthly bill.`
    : pickupPriceLine(offer?.price ?? 0, owner);
  /** What is booked can be the other one: there is one at a time. */
  const bringing = open ? !!open.window : dropOff;
  const word = bringing ? 'drop-off' : 'pickup';
  const cannot = busy || cardFirst || things.length === 0;
  const problemAt = (where: Problem['where']) =>
    problem?.where === where && (
      <Text accessibilityRole="alert" style={styles.error}>
        {problem.text}
      </Text>
    );

  return (
    <BackScreen
      ref={list}
      loading={loading}
      title={
        open || !canManage
          ? `${owner ? `${firstName(owner)}’s` : 'Your'} ${word}`
          : `Book a ${word}`
      }
    >
      <View>
        <AgreementFirst
          visible={agreeing}
          customerId={ownerId}
          onAccepted={() => {
            setAgreeing(false);
            void book();
          }}
          onClose={() => setAgreeing(false)}
        />
        <WhoseThings />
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
              {pickupWhen(open, openSite?.timezone ?? OFFICE_TZ)}
              {open.window ? collectAt(openSite ?? null) : ` · ${open.address}`}
            </Text>
            <Text style={styles.small}>
              {open.window
                ? 'Come any time in that window. We label and photograph each thing with you.'
                : 'A driver labels and photographs each thing at the door.'}{' '}
              {owner ? `${owner} confirms` : 'You confirm'} the count.
            </Text>
            {open.price_cents > 0 && (
              <Text style={styles.small}>
                {formatCents(open.price_cents)} for the pickup, on {owner ? 'their' : 'your'}{' '}
                monthly bill.
              </Text>
            )}
            {bringing !== dropOff && (
              <Text style={styles.small}>
                You can book a {dropOff ? 'drop-off' : 'pickup'} once this {word} is done or
                cancelled.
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
              );
            })}
            {later > 0 && (
              <Text style={[styles.small, { marginTop: 10 }]}>
                {count(later, 'more thing')} on your pickup list {later === 1 ? 'goes' : 'go'} with
                the next one, because this one is booked already.
              </Text>
            )}
            {problemAt('cancel')}
            {asking ? (
              <Confirm
                question={`Cancel your ${word} on ${dayName(open.pickup_date)}?`}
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
                  <Text style={styles.secondaryText}>Cancel this {word}</Text>
                </Pressable>
              )
            )}
          </>
        ) : !canManage ? (
          <Text style={styles.lede}>
            No {word} is booked. {owner} can book one.
          </Text>
        ) : (
          <>
            <Text style={styles.lede}>
              {dropOff
                ? 'Bring your things to our storage at one of these times. We label everything with you and put it away.'
                : `We come to ${owner ? 'the' : 'your'} door on pickup day, label everything and take it to our storage.`}
            </Text>
            {owner && (
              <Text style={[styles.small, { marginTop: 6 }]}>
                {owner} pays for what you send. The things are{' '}
                {team !== null ? 'the team’s' : 'theirs'}.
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
                  {dropOff ? 'Which storage?' : 'Where are you?'}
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
              {dropOff ? 'Time' : 'Day'}
            </Text>
            {dropOff && siteId && (
              <Text style={[styles.small, { marginBottom: 10 }]}>
                You bring them to us{collectAt(sites.find((s) => s.id === siteId) ?? null)}.
              </Text>
            )}
            {sites.length === 0 ? (
              <Text style={styles.small}>
                We are not booking {dropOff ? 'drop-offs' : 'pickups'} right now.
              </Text>
            ) : !siteId ? (
              <Text style={styles.small}>Pick a place first.</Text>
            ) : !offer ? (
              <ActivityIndicator color={colors.green} />
            ) : dropOff ? (
              <TimeChoices
                slots={offer.times}
                timeZone={timeZone}
                value={when}
                onChange={choose}
                none="No times are open right now. Check again soon, or book a pickup."
              />
            ) : offer.days.length === 0 ? (
              <Text style={styles.small}>No pickup days are open right now.</Text>
            ) : (
              <View style={styles.wrap} accessibilityRole="radiogroup">
                {offer.days.map((d) => (
                  <Pressable
                    key={d}
                    accessibilityRole="radio"
                    aria-checked={when === d}
                    onPress={() => choose(d)}
                    style={[styles.chip, when === d && styles.chipOn]}
                  >
                    <Text style={[styles.chipText, when === d && { color: colors.white }]}>
                      {dayName(d)}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
            {problemAt('day')}

            {!dropOff && (
              <>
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
              </>
            )}

            <Text style={styles.section}>
              {dropOff ? 'What are you bringing?' : 'What are we picking up?'}
            </Text>
            <Text style={[styles.small, { marginBottom: 10 }]}>
              Tap what you have. A rough count is fine:{' '}
              {dropOff
                ? 'we count everything with you when you come.'
                : 'the driver counts everything with you at your door.'}
            </Text>
            {things.some((t) => kept.includes(t.id)) && (
              <Text style={[styles.small, { marginBottom: 10 }]}>
                Kept from last time. Take off anything that stays this time.
              </Text>
            )}
            {things.some((t) => t.fromHome) && (
              <Text style={[styles.small, { marginBottom: 10 }]}>
                From your places at home. Taking something off here keeps it at home.
              </Text>
            )}
            {later > 0 && (
              <Text style={[styles.small, { marginBottom: 10 }]}>
                One {word} holds {MAX_PICKUP_THINGS} things. {count(later, 'thing')} more{' '}
                {later === 1 ? 'stays' : 'stay'} on your list for the next one.
              </Text>
            )}
            {problemAt('things')}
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

            <Text style={styles.section}>
              {dropOff ? 'Anything we should know?' : 'Anything the driver should know?'}
            </Text>
            <TextInput
              accessibilityLabel={dropOff ? 'Notes for us' : 'Notes for the driver'}
              value={notes}
              onChangeText={setNotes}
              placeholder={
                dropOff
                  ? 'Optional, e.g. a heavy dresser'
                  : 'Optional, e.g. stairs, or a heavy dresser'
              }
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            {!owner && (
              <View style={{ marginTop: 20 }}>
                <CheckRow
                  label={AI_HELP.atPickup}
                  detail={AI_HELP.atPickupMore}
                  on={aiTeam ?? profile?.ai_team === true}
                  onPress={() => setAiTeam(!(aiTeam ?? profile?.ai_team === true))}
                />
              </View>
            )}

            {cardFirst && (
              <>
                <Text style={styles.section}>Card for your bill</Text>
                <Text style={styles.small}>
                  Save a card before your first {word}. Nothing is charged now. On the first of each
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
              accessibilityState={{ disabled: cannot }}
              disabled={cannot}
              onPress={() => void book()}
              style={[styles.primary, cannot && { opacity: 0.6 }]}
            >
              {busy ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={styles.primaryText}>
                  {things.length === 0
                    ? 'Tap what you have first'
                    : cardFirst
                      ? 'Add a card first'
                      : `Book ${word} of ${things.length} ${things.length === 1 ? 'thing' : 'things'}`}
                </Text>
              )}
            </Pressable>
          </>
        )}
      </View>
    </BackScreen>
  );
}

const useStyles = themedStyles((colors) => ({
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
