// One item: its photo, name and place, then what it is, line by line. Tapping a line changes it there.
import {
  binTitle,
  bookCollection,
  bringHome,
  canDelete,
  collectAt,
  deliveryOf,
  getBinsToDeliver,
  getCollectionSlots,
  getItemSite,
  getMyBookings,
  galleryPhotos,
  homeSaleOf,
  postedOn,
  getMyItem,
  giveThing,
  itemName,
  keepStored,
  listCategories,
  moveCollection,
  photoUrls,
  placeName,
  sellerShare,
  sellItem,
  setMyMainPhoto,
  smallest,
  startingPrices,
  suggestDetails,
  suggestedPrices,
  tagThings,
  whoseThing,
  withdrawItem,
  type BinToDeliver,
  type Category,
  type CollectionBooking,
  type CollectionSlot,
  type ItemSite,
  type MyItem,
  type Suggestion,
  type WhoseThing,
} from '@storage/api';
import * as Crypto from 'expo-crypto';
import {
  conditionInfo,
  dayName,
  firstName,
  formatCents,
  makeText,
  OFFICE_TZ,
  settingsSchema,
  THING_TAGS,
  windowLabel,
  type ThingTag,
} from '@storage/core';
import { touch } from '@storage/ui';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View, type ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AddPhotoSheet } from '@/components/add-photo-sheet';
import { AiQuestion } from '@/components/ai-help';
import { goBack } from '@/components/back-screen';
import { Confirm } from '@/components/confirm';
import { DeleteThing } from '@/components/delete-thing';
import { DoneLine } from '@/components/fact-line';
import { ForInsurance, ForInsuranceToRead } from '@/components/for-insurance';
import { ItemPhotos } from '@/components/item-photos';
import { LineIcon } from '@/components/line-icon';
import { LabelLine, OwnThing } from '@/components/own-thing';
import { PhotoViewer } from '@/components/photo-viewer';
import { CardButton, CardButtons, PlaceCard } from '@/components/place-card';
import { SellMyself, soldMyself } from '@/components/sell-myself';
import { PriceField } from '@/components/price-field';
import { TimeChoices } from '@/components/time-choices';
import { WhoseThingSection } from '@/components/whose-thing';
import { ThingFacts, ThingFactsToRead, ThingWorth, type Part } from '@/components/thing-facts';
import { SlidingPage } from '@/components/slide-away';
import { type } from '@/lib/fonts';
import { useItemDetails } from '@/lib/item-details';
import { pickAndUpload } from '@/lib/photos';
import { plainError } from '@/lib/plain-error';
import { present } from '@/lib/present';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { linksTo } from '@/lib/stuff';
import { useTeams } from '@/lib/teams';
import { themedStyles, useColors } from '@/lib/theme';

/** What they are doing with what we have: taking it off sale, selling it, or bringing it home. */
type Doing = 'stored' | 'for_sale' | 'home';
/** A message shows next to the thing it is about, never off screen at the top. */
type Message = {
  where: 'photos' | 'tags' | 'suggest' | 'home' | 'action';
  text: string;
  ok?: boolean;
};

/** How high the close button reaches over the page. */
const TOP = 76;
const NO_TIMES = 'No collection times are open yet. We will let you know.';

export default function ItemScreen() {
  const colors = useColors();
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  /** Where the page starts, under its top part. */
  const start = useRef<ComponentRef<typeof View>>(null);
  const [item, setItem] = useState<MyItem>();
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [commissionBps, setCommissionBps] = useState(3000);
  const [loadError, setLoadError] = useState<string>();
  const [message, setMessage] = useState<Message>();
  const [asking, setAsking] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [busy, setBusy] = useState(false);

  /** The last change of a tag, while it is being saved. */
  const tagging = useRef<Promise<void>>(Promise.resolve());

  const details = useItemDetails(id);
  const { start: startDetails, flush } = details;
  const [doing, setDoing] = useState<Doing>();
  /** What is open to be changed. One at a time. */
  const [open, setOpen] = useState<Part>();
  const [minPrice, setMinPrice] = useState(100);
  const [categories, setCategories] = useState<Category[]>([]);
  /** Which photo they are looking at. */
  const [looking, setLooking] = useState<number>();
  /** Whether they are choosing where a new photo comes from. */
  const [addingPhoto, setAddingPhoto] = useState(false);
  /** The same for a receipt, and what to do with the answer. */
  const [addingReceipt, setAddingReceipt] = useState<(source: 'camera' | 'library') => void>();
  const [canSuggest, setCanSuggest] = useState(false);
  const { profile, session, open: openings } = useSession();
  const ai = profile?.ai_allowed === true;
  /** Whose it is, and what they may do with it. */
  const [belongs, setBelongs] = useState<WhoseThing | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestion, setSuggestion] = useState<Suggestion>();
  const [askedPrice, setAskedPrice] = useState<number | null>(null);
  const [askedFloor, setAskedFloor] = useState<number | null>(null);
  // A price from before, or the one offered to start with, is never below what we accept.
  const price = askedPrice == null ? null : Math.max(askedPrice, minPrice);
  const floor = askedFloor == null ? null : Math.max(askedFloor, minPrice);
  const [slots, setSlots] = useState<CollectionSlot[]>([]);
  const [slot, setSlot] = useState<string>();
  const [changingTime, setChangingTime] = useState(false);
  const [booking, setBooking] = useState<CollectionBooking>();
  const [site, setSite] = useState<ItemSite | null>(null);
  /** Its bin, when we can bring that to the door. */
  const [bin, setBin] = useState<BinToDeliver>();
  const { accessTo, reload: reloadTeams } = useTeams();

  /** Show the item, without touching anything being typed or chosen. */
  const show = useCallback((next: MyItem) => {
    setItem(next);
    photoUrls(supabase, next.photos.map(smallest))
      .then(setUrls)
      .catch(() => undefined);
  }, []);

  const loadTimes = useCallback(
    () =>
      Promise.all([
        getCollectionSlots(supabase, id),
        getMyBookings(supabase),
        getItemSite(supabase, id),
      ]).then(([open, all, at]) => {
        setSite(at);
        setSlots(open);
        setBooking(all.find((b) => b.items.some((i) => i.item_id === id)));
      }),
    [id],
  );

  useEffect(() => {
    loadTimes().catch(() => undefined);
    listCategories(supabase)
      .then(setCategories)
      .catch(() => undefined);
    Promise.all([getMyItem(supabase, id), whoseThing(supabase, id)])
      .then(([next, whose]) => {
        setBelongs(whose);
        show(next);
        startDetails(next);
        const start = startingPrices(next);
        setAskedPrice(start.price);
        setAskedFloor(start.floor);
        getBinsToDeliver(supabase, next.owner_id)
          .then((bins) => setBin(bins.find((b) => b.id === next.location?.id)))
          .catch(() => undefined);
      })
      .catch(() => setLoadError('Could not open this item.'));
    supabase
      .from('settings')
      .select('commission_rate_bps, minimum_price_cents, photo_suggestions')
      .single()
      .then(({ data }) => {
        const parsed = settingsSchema
          .pick({ commission_rate_bps: true, minimum_price_cents: true, photo_suggestions: true })
          .safeParse(data);
        if (!parsed.success) return;
        setCommissionBps(parsed.data.commission_rate_bps);
        setMinPrice(parsed.data.minimum_price_cents);
        setCanSuggest(parsed.data.photo_suggestions);
      });
  }, [id, show, startDetails, loadTimes]);

  // Back from another screen, such as the one that puts a label on it.
  useFocusEffect(
    useCallback(() => {
      getMyItem(supabase, id)
        .then(show)
        .catch(() => undefined);
    }, [id, show]),
  );

  /** Save what was typed, act, then either close or show the result where it happened. */
  async function run(where: Message['where'], action: () => Promise<void | false>, done?: string) {
    setBusy(true);
    setMessage(undefined);
    try {
      await flush();
      const result = await action();
      if (done === undefined) {
        router.back();
        return;
      }
      if (result === false) return;
      // It worked: a slow refresh must not read as a failure.
      await Promise.all([getMyItem(supabase, id).then(show), loadTimes()]).catch(() => undefined);
      setMessage({ where, text: done, ok: true });
    } catch (e) {
      setMessage({ where, text: plainError(e) });
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }

  async function close() {
    try {
      await flush();
      router.back();
    } catch {
      setUnsaved(true);
    }
  }

  /** In place of this screen, so that coming back does not show the thing as it was. */
  async function openDelivery(binId?: string) {
    try {
      await flush();
      router.replace({ pathname: '/delivery', params: binId ? { bin: binId } : {} });
    } catch {
      setUnsaved(true);
    }
  }

  if (!item) {
    return (
      <SafeAreaView style={styles.center}>
        {loadError ? (
          <Text style={styles.error}>{loadError}</Text>
        ) : (
          <ActivityIndicator color={colors.green} />
        )}
      </SafeAreaView>
    );
  }

  const p = present(item, colors);
  const pictures = galleryPhotos(item);
  const small = pictures.map((ph) => {
    const [path, url] = [smallest(ph), urls[smallest(ph)]];
    return { key: ph.storage_path, small: url ? { url, path } : undefined };
  });
  // Times are on the clock where the thing is.
  const timeZone = site?.timezone ?? OFFICE_TZ;
  const where = collectAt(site);
  // Someone else, whose account it is in. What the team shares can be in their own.
  const access = accessTo(item.owner_id, item.shared);
  const theirAccount = item.owner_id !== session?.user.id;
  const owner = theirAccount
    ? access.name === 'Someone else'
      ? (belongs?.whose ?? access.name)
      : access.name
    : null;
  // Someone on the owner's team may only be allowed to look, or to move it.
  const canManage = belongs?.can_change ?? false;
  // In a place of their own: we do not have it, so we cannot sell it or bring it.
  const own = item.in_own_place;
  // The least we sell for says nothing about a thing at home.
  const least = own ? 100 : minPrice;
  const changeable = canManage && !own && ['stored', 'for_sale'].includes(item.status);
  const delivery = deliveryOf(item);
  const theirs = !['sold', 'handed_over', 'returned'].includes(item.status);
  const editable = canManage && theirs;
  const name = itemName({ title: details.title.trim() || item.title });
  const chosen = slots.find((sl) => sl.id === slot);
  // The current time is not a change of time.
  const otherSlots = booking
    ? slots.filter((sl) => Date.parse(sl.starts_at) !== Date.parse(booking.window.starts_at))
    : slots;
  const priceMissing = price == null || floor == null;
  // Selling a thing at home: a line, until it is sold. Then that is the news about it.
  const sells =
    canManage && (openings.selling || !!item.own_sale || !!homeSaleOf(item) || !!postedOn(item));
  const sold = soldMyself(item);

  const book = (windowId: string) =>
    bookCollection(supabase, { bookingId: Crypto.randomUUID(), windowId, itemIds: [id] });

  /** Opens it under the place, or closes it. */
  function choose(next?: Doing) {
    setDoing(next);
    setAsking(false);
    setMessage(undefined);
  }

  /** Shows at once. Saved one after the other, so that two quick taps end as they were tapped. */
  async function toggleTag(tag: ThingTag) {
    if (!item) return;
    const on = !item.tags.includes(tag);
    const put = (to: boolean) =>
      setItem(
        (i) => i && { ...i, tags: THING_TAGS.filter((t) => (t === tag ? to : i.tags.includes(t))) },
      );
    put(on);
    setMessage(undefined);
    const save = tagging.current.then(() =>
      tagThings(supabase, [id], { [on ? 'add' : 'remove']: [tag] }),
    );
    tagging.current = save.catch(() => undefined);
    try {
      await save;
    } catch (e) {
      put(!on);
      setMessage({ where: 'tags', text: plainError(e) });
    }
  }

  const addPhoto = (source: 'camera' | 'library') =>
    void run(
      'photos',
      async () => ((await pickAndUpload(id, source)) ? undefined : false),
      'Photo added.',
    );

  async function suggest() {
    setSuggesting(true);
    setSuggestion(undefined);
    setMessage(undefined);
    try {
      setSuggestion(await suggestDetails(supabase, id));
    } catch (e) {
      setMessage({ where: 'suggest', text: plainError(e) });
    } finally {
      setSuggesting(false);
    }
  }

  function applySuggestion(s: Suggestion) {
    // A thing already for sale keeps its price until they change it.
    const newPrices = item?.status === 'for_sale' ? null : suggestedPrices(s.price, least);
    details.change({
      title: s.title,
      // Notes they wrote themselves are never replaced.
      ...(details.description.trim() ? {} : { description: s.description }),
      // Once we have checked it, what we found stands.
      ...(item?.listed_at
        ? {}
        : {
            // A kind belongs to one category.
            ...(s.category && s.category.slug !== details.category
              ? { category: s.category.slug, kind: null }
              : {}),
            brand: s.brand ?? details.brand,
            model: s.model ?? details.model,
            color: s.color ?? details.color,
            condition: s.condition ?? details.condition,
            ...(details.conditionNote.trim() ? {} : { conditionNote: s.marks ?? '' }),
          }),
      replacementCost: s.replacement ?? details.replacementCost,
      ...(newPrices ? { askingPrice: newPrices.listPrice, lowestPrice: newPrices.floorPrice } : {}),
    });
    if (newPrices) {
      setAskedPrice(newPrices.listPrice);
      setAskedFloor(newPrices.floorPrice);
    }
    setSuggestion(undefined);
  }

  const guess = [
    suggestion?.category?.name,
    makeText({ brand: suggestion?.brand ?? undefined, model: suggestion?.model ?? undefined }),
    suggestion?.color,
    suggestion?.condition && `${conditionInfo(suggestion.condition).label} condition`,
  ]
    .filter(Boolean)
    .join(' · ');

  // Recognised, not read: shown so they can check, and never filled in for them.
  const maybe = makeText({
    brand: suggestion?.maybe_brand ?? undefined,
    model: suggestion?.maybe_model ?? undefined,
  });

  const messageAt = (where: Message['where']) =>
    message?.where === where && (
      <Text accessibilityRole="alert" style={message.ok ? styles.notice : styles.error}>
        {message.text}
      </Text>
    );

  const save = {
    open,
    onOpen: (part?: Part) => {
      if (open === 'name') details.leaveTitle();
      setOpen(part);
    },
    status: details.error ? (
      <Text accessibilityRole="alert" style={[styles.error, { marginTop: 0 }]}>
        {details.error}
      </Text>
    ) : (
      <Text accessibilityLiveRegion="polite" style={styles.hint}>
        {details.status === 'saving'
          ? 'Saving…'
          : details.status === 'saved'
            ? 'Saved.'
            : 'It saves by itself.'}
      </Text>
    ),
  };

  const selling = (
    <SellMyself
      item={item}
      beforeLeaving={flush}
      onBack={() => getMyItem(supabase, id).then(show)}
    />
  );

  return (
    <>
      <SlidingPage
        ref={page}
        color={colors.white}
        over
        above={12}
        keyboardDismissMode="on-drag"
        header={
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={() => void close()}
              style={styles.close}
            >
              <LineIcon name="close" size={18} />
            </Pressable>

            {/* With the close button, so that it is seen from any place on the screen. */}
            {unsaved && (
              <Confirm
                question="Your changes are not saved."
                detail={details.error}
                yes="Try again"
                no="Close without saving"
                onYes={() => {
                  setUnsaved(false);
                  void close();
                }}
                onNo={() => {
                  details.discard();
                  router.back();
                }}
              />
            )}
          </>
        }
      >
        <View ref={start} collapsable={false} />
        <View style={styles.photos}>
          <ItemPhotos
            name={name}
            pictures={pictures}
            urls={urls}
            color={p.fg}
            onLook={setLooking}
            onAdd={editable ? () => setAddingPhoto(true) : undefined}
            busy={busy}
          />
        </View>
        {messageAt('photos')}
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={styles.h2}>
            {name}
          </Text>
          {editable && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Change the name"
              aria-expanded={open === 'name'}
              onPress={() => save.onOpen(open === 'name' ? undefined : 'name')}
              style={({ pressed }) => [styles.pencil, pressed && { opacity: 0.7 }]}
            >
              <LineIcon name="pencil" color={colors.muted} />
            </Pressable>
          )}
        </View>
        {theirs && item.estimated_value != null && (
          <Text style={styles.worth}>
            {item.estimated_value === 0
              ? 'We estimate it would not sell for much'
              : `Estimated value ${formatCents(item.estimated_value)}`}
          </Text>
        )}
        {editable && open === 'name' && (
          <View style={{ marginTop: 10, gap: 12 }}>
            <TextInput
              accessibilityLabel="Name"
              autoFocus
              value={details.title}
              onChangeText={(title) => details.change({ title })}
              onBlur={details.leaveTitle}
              onSubmitEditing={() => save.onOpen()}
              returnKeyType="done"
              maxLength={120}
              placeholder="What is it?"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />
            <DoneLine status={save.status} onDone={() => save.onOpen()} />
          </View>
        )}
        {item.status === 'for_sale' && !item.listed_at && (
          <View style={styles.homeBox}>
            <Text style={styles.homeText}>
              We are checking it and taking photos. We tell you when it is in the shop.
            </Text>
          </View>
        )}
        {!item.own_sale && (item.status === 'sold' || item.status === 'handed_over') && (
          <Text style={styles.soldNote}>
            Sold{item.list_price != null ? ` for ${formatCents(item.list_price)}` : ''}. After the{' '}
            {commissionBps / 100}% selling fee,{' '}
            {item.list_price != null
              ? formatCents(sellerShare(item.list_price, commissionBps))
              : 'the rest'}{' '}
            comes off {owner ? 'their' : 'your'} bill.
          </Text>
        )}
        {delivery && (
          <View style={styles.homeBox}>
            <Text style={styles.homeText}>
              {item.status === 'ready'
                ? `It is in the van, on its way to ${owner ? 'their' : 'your'} door.`
                : `We bring it to ${owner ? 'their' : 'your'} door on ${dayName(delivery.delivery_date)}, with everything in ${placeName(item) ?? 'its bin'}.`}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => void openDelivery()}
              style={styles.secondary}
            >
              <Text style={styles.secondaryText}>See the delivery</Text>
            </Pressable>
          </View>
        )}
        {!delivery && (item.status === 'return_requested' || item.status === 'ready') && (
          <View style={styles.homeBox}>
            <Text style={styles.homeText}>
              {item.status === 'ready'
                ? `Ready to collect${where}.`
                : 'Coming home. We are getting it ready.'}
              {booking || !canManage ? '' : ' Pick a time to collect it.'}
            </Text>
            {booking && (
              <Text style={[styles.homeText, { fontFamily: type.semibold }]}>
                {owner ? 'Time' : 'Your time'}: {windowLabel(booking.window, timeZone)}
              </Text>
            )}
            {canManage && (!booking || changingTime) && (
              <>
                <TimeChoices
                  slots={otherSlots}
                  timeZone={timeZone}
                  value={slot}
                  onChange={setSlot}
                  none={booking ? 'No other times are open right now.' : NO_TIMES}
                />
                {booking && booking.items.length > 1 && (
                  <Text style={styles.hint}>
                    This moves all {booking.items.length} things you are collecting then.
                  </Text>
                )}
                {chosen && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ busy, disabled: busy }}
                    disabled={busy}
                    onPress={() =>
                      void run(
                        'home',
                        async () => {
                          if (booking) await moveCollection(supabase, booking.id, chosen.id);
                          else await book(chosen.id);
                          setSlot(undefined);
                          setChangingTime(false);
                        },
                        booking ? 'Your time is changed.' : 'Booked. See you then.',
                      )
                    }
                    style={[styles.primary, { marginTop: 0 }]}
                  >
                    <Text style={styles.primaryText}>
                      {booking ? 'Change to this time' : 'Book this time'}
                    </Text>
                  </Pressable>
                )}
              </>
            )}
            {canManage && booking && (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setSlot(undefined);
                  setMessage(undefined);
                  setChangingTime(!changingTime);
                }}
                style={styles.secondary}
              >
                <Text style={styles.secondaryText}>
                  {changingTime ? 'Keep my time' : 'Change time'}
                </Text>
              </Pressable>
            )}
            {canManage && item.status === 'return_requested' && (
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() =>
                  void run(
                    'home',
                    async () => {
                      await keepStored(supabase, id);
                      setSlot(undefined);
                      setChangingTime(false);
                      choose();
                    },
                    `${name} stays stored.`,
                  )
                }
                style={styles.secondary}
              >
                <Text style={styles.secondaryText}>Keep it stored instead</Text>
              </Pressable>
            )}
          </View>
        )}
        {messageAt('home')}

        {sells && sold && selling}
        {own && !item.own_sale && (
          <View style={styles.part}>
            <OwnThing
              item={item}
              name={name}
              canManage={canManage}
              canMove={belongs?.can_move ?? false}
              beforeLeaving={flush}
              onChanged={() => getMyItem(supabase, id).then(show)}
              // Just under the close button, which comes back on the way up.
              onResult={(part) =>
                start.current?.measureInWindow((_x, from) =>
                  part.measureInWindow((_left, to) =>
                    page.current?.scrollTo({ y: Math.max(0, to - from - TOP), animated: true }),
                  ),
                )
              }
            />
          </View>
        )}
        {!own && !['sold', 'handed_over'].includes(item.status) && (
          <View style={styles.part}>
            <PlaceCard
              title={placeName(item) ?? p.label}
              detail={
                placeName(item)
                  ? `STOR.IST storage${site?.city ? `, ${site.city}` : ''}`
                  : undefined
              }
              more={
                item.status === 'for_sale'
                  ? p.meta
                  : placeName(item) && item.status !== 'stored'
                    ? p.label
                    : undefined
              }
            >
              {changeable && !doing && (
                <CardButtons>
                  {item.status === 'for_sale' && (
                    <>
                      <CardButton wide label="Change price" onPress={() => choose('for_sale')} />
                      <CardButton wide label="Take it off sale" onPress={() => choose('stored')} />
                    </>
                  )}
                  <CardButton wide label="Bring it home" onPress={() => choose('home')} />
                  {/* While selling is not open for them, only what is already for sale shows it. */}
                  {item.status !== 'for_sale' && openings.selling && (
                    <CardButton wide label="Sell it" onPress={() => choose('for_sale')} />
                  )}
                </CardButtons>
              )}
            </PlaceCard>
            {changeable && doing === 'for_sale' && (
              <View style={styles.sellBox}>
                <PriceField
                  label="Your price"
                  value={price}
                  min={minPrice}
                  onChange={setAskedPrice}
                  big
                />
                {price != null && (
                  <Text style={styles.youGet}>
                    {owner ? `${firstName(owner)} gets` : 'You get'}{' '}
                    {formatCents(sellerShare(price, commissionBps))} after the {commissionBps / 100}
                    % selling fee
                  </Text>
                )}
                <PriceField
                  label="Lowest price you would take"
                  value={floor != null && price != null ? Math.min(floor, price) : floor}
                  min={minPrice}
                  max={price ?? undefined}
                  onChange={setAskedFloor}
                />
                <Text style={styles.hint}>
                  We never sell for less than this.{' '}
                  {owner
                    ? `The money goes to ${owner}: off their bill first, then to them.`
                    : 'Your share comes off your bill first, then goes to you.'}
                  {minPrice > 100 &&
                    ` We sell things for ${formatCents(minPrice)} or more. Put smaller things together and sell them as one lot.`}
                </Text>
              </View>
            )}
            {changeable && doing === 'home' && (
              <View style={[styles.sellBox, { backgroundColor: colors.greenWash }]}>
                <Text style={styles.hint}>
                  Pick a time to collect it{where}. We have it ready in the collection locker.
                </Text>
                <TimeChoices
                  slots={slots}
                  timeZone={timeZone}
                  value={slot}
                  onChange={setSlot}
                  none={NO_TIMES}
                />
                {bin && (
                  <>
                    <Text style={styles.hint}>
                      Or we bring all of {binTitle(bin)} to {owner ? 'their' : 'your'} door
                      {bin.price_cents > 0 ? ` for ${formatCents(bin.price_cents)}` : ''}.
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void openDelivery(bin.id)}
                      style={styles.secondary}
                    >
                      <Text style={styles.secondaryText}>Have {binTitle(bin)} delivered</Text>
                    </Pressable>
                  </>
                )}
              </View>
            )}

            {messageAt('action')}
            {changeable && doing === 'stored' && (
              <Confirm
                question={`Take ${name} off sale?`}
                detail={`It stays in ${placeName(item) ?? 'storage'}.`}
                yes="Yes, take it off sale"
                no="Keep it for sale"
                busy={busy}
                onYes={() => void run('action', () => withdrawItem(supabase, id))}
                onNo={() => choose()}
              />
            )}
            {changeable && doing === 'home' && asking && (
              <Confirm
                question={
                  chosen
                    ? `Bring ${name} home and collect it ${windowLabel(chosen, timeZone)}?`
                    : `Bring ${name} home?`
                }
                detail={`${item.status === 'for_sale' ? 'It comes off sale. ' : ''}${
                  chosen ? '' : 'You can pick a time to collect it later. '
                }Until we have it ready, you can still keep it stored.`}
                yes={chosen ? 'Yes, book it' : 'Yes, bring it home'}
                no="Not yet"
                busy={busy}
                onYes={() =>
                  void run('action', () => (chosen ? book(chosen.id) : bringHome(supabase, id)))
                }
                onNo={() => setAsking(false)}
              />
            )}
            {changeable && doing && doing !== 'stored' && !asking && (
              <View style={{ gap: 10 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{
                    busy,
                    disabled: busy || (doing === 'for_sale' && priceMissing),
                  }}
                  disabled={busy || (doing === 'for_sale' && priceMissing)}
                  onPress={() => {
                    if (doing === 'home') {
                      setMessage(undefined);
                      setAsking(true);
                    } else if (price != null && floor != null)
                      void run('action', () =>
                        sellItem(supabase, id, {
                          listPrice: price,
                          floorPrice: Math.min(floor, price),
                        }),
                      );
                  }}
                  style={[styles.primary, doing === 'for_sale' && priceMissing && { opacity: 0.6 }]}
                >
                  {busy ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={styles.primaryText}>
                      {doing === 'home'
                        ? slot
                          ? 'Book this time'
                          : 'Bring it home'
                        : price == null
                          ? 'Type a price first'
                          : item.status === 'for_sale'
                            ? `Update price to ${formatCents(price)}`
                            : `Sell it for ${formatCents(price)}`}
                    </Text>
                  )}
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: busy }}
                  disabled={busy}
                  onPress={() => choose()}
                  style={styles.secondary}
                >
                  <Text style={styles.secondaryText}>Cancel</Text>
                </Pressable>
              </View>
            )}
          </View>
        )}

        {editable ? (
          <View style={styles.part}>
            <Text style={styles.title}>About it</Text>
            {/* What is being changed says so itself. */}
            {!open && (details.error || details.status !== 'idle') ? (
              save.status
            ) : (
              <Text style={[styles.hint, { marginBottom: 4 }]}>Tap a line to change it.</Text>
            )}
            {canSuggest && (
              <View style={{ marginBottom: 12, gap: 8 }}>
                {suggestion ? (
                  <View accessibilityLiveRegion="polite" style={styles.homeBox}>
                    <Text style={styles.label}>{suggestion.title}</Text>
                    <Text style={styles.homeText}>{suggestion.description}</Text>
                    {guess && <Text style={styles.homeText}>{guess}</Text>}
                    {suggestion.marks && (
                      <Text style={styles.homeText}>Marks: {suggestion.marks}</Text>
                    )}
                    {maybe !== '' && (
                      <Text style={styles.homeText}>
                        Maybe {maybe}. We could not read that on it, so we do not fill it in.
                      </Text>
                    )}
                    {suggestion.price && (
                      <Text style={styles.homeText}>
                        Might sell for {formatCents(suggestion.price.low)} to{' '}
                        {formatCents(suggestion.price.ask)}.
                        {!own &&
                          suggestion.price.ask < minPrice &&
                          ` We sell things for ${formatCents(minPrice)} or more, so it may be better as part of a lot.`}
                      </Text>
                    )}
                    {suggestion.replacement != null && (
                      <Text style={styles.homeText}>
                        Costs about {formatCents(suggestion.replacement)} to buy again, new.
                      </Text>
                    )}
                    <Text style={styles.hint}>
                      This is a guess from the photo. Check it before you {own ? 'use it' : 'sell'}.
                      {details.description.trim() ? ' Your own notes stay as they are.' : ''}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => applySuggestion(suggestion)}
                      style={[styles.primary, { marginTop: 0 }]}
                    >
                      <Text style={styles.primaryText}>Use this</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setSuggestion(undefined)}
                      style={styles.secondary}
                    >
                      <Text style={styles.secondaryText}>No thanks</Text>
                    </Pressable>
                  </View>
                ) : !ai ? (
                  <AiQuestion />
                ) : (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ busy: suggesting, disabled: suggesting }}
                      disabled={suggesting}
                      onPress={() => void suggest()}
                      style={styles.fill}
                    >
                      <LineIcon name="sparkle" color={colors.green} />
                      <Text style={styles.fillText}>
                        {suggesting ? 'Looking at the photo…' : 'Fill this in from the photo'}
                      </Text>
                    </Pressable>
                    <Text style={styles.hint}>
                      You check it before it is saved. Sends the photos of this thing to an AI
                      service (Anthropic).
                    </Text>
                  </>
                )}
                {messageAt('suggest')}
              </View>
            )}
            <ThingFacts
              {...save}
              item={item}
              details={details}
              categories={categories}
              own={own}
              onTag={(tag) => void toggleTag(tag)}
              tagProblem={messageAt('tags')}
            />
          </View>
        ) : (
          <View style={styles.part}>
            <Text style={styles.title}>About it</Text>
            <View>
              <ThingFactsToRead item={item} categories={categories} />
              <ForInsuranceToRead item={item} />
            </View>
            {!canManage && (
              <Text style={[styles.hint, { marginTop: 8 }]}>
                {belongs && !belongs.can_move
                  ? `${owner} lets you look at this. Ask them if something should change.`
                  : `This belongs to ${owner}. Ask them if something should change.`}
              </Text>
            )}
          </View>
        )}
        {editable && (
          <View style={styles.part}>
            <Text style={[styles.title, { marginBottom: 4 }]}>What it is worth</Text>
            <ThingWorth
              {...save}
              item={item}
              details={details}
              least={least}
              own={own}
              onAsking={setAskedPrice}
              onLowest={setAskedFloor}
            />
          </View>
        )}
        {editable && (
          <View style={styles.part}>
            <Text style={styles.title}>For insurance</Text>
            <Text style={[styles.hint, { marginBottom: 4 }]}>
              Insurers ask for these after a loss. Only you and who you share this with can see
              them.
            </Text>
            <ForInsurance
              {...save}
              item={item}
              details={details}
              askSource={(onPick) => setAddingReceipt(() => onPick)}
              onChanged={() => getMyItem(supabase, id).then(show)}
            />
          </View>
        )}
        {/* Who may only look or move it reads whose it is under About it. */}
        {belongs && (belongs.goes_to.length > 0 || (canManage && belongs.whose)) && (
          <WhoseThingSection
            name={name}
            belongs={belongs}
            userId={session?.user.id ?? ''}
            onGive={async (to) => {
              await flush();
              await giveThing(supabase, id, to);
              // The team's list may be new, or gone.
              await reloadTeams();
              const whose = await whoseThing(supabase, id);
              // Someone else's, in no place they share: they no longer see it.
              if (!whose) return router.back();
              setBelongs(whose);
              await getMyItem(supabase, id).then(show);
            }}
          />
        )}
        <View style={{ marginTop: 20 }}>
          {sells && !sold && selling}
          {own && !item.own_sale && canManage && belongs?.can_move && (
            <LabelLine item={item} name={name} />
          )}
          {canManage && canDelete(item) && (
            <DeleteThing
              line
              key={item.id}
              item={item}
              onDeleted={() => {
                // What was typed has nowhere to go any more.
                details.discard();
                goBack();
              }}
            />
          )}
        </View>
      </SlidingPage>
      {addingPhoto && <AddPhotoSheet onPick={addPhoto} onClose={() => setAddingPhoto(false)} />}
      {addingReceipt && (
        <AddPhotoSheet
          title="Add a receipt"
          onPick={addingReceipt}
          onClose={() => setAddingReceipt(undefined)}
        />
      )}
      {looking !== undefined && (
        <PhotoViewer
          title={name}
          photos={small}
          load={async () => {
            const big = await linksTo(small.map((ph) => ph.key));
            return small.map((ph) => ({ ...ph, url: big[ph.key] }));
          }}
          start={looking}
          action={
            editable && !busy && pictures.length > 1
              ? {
                  label: 'Use as the main photo',
                  hidden: (at) => at === 0,
                  onPress: (at) =>
                    void run(
                      'photos',
                      () => setMyMainPhoto(supabase, id, pictures[at]!.id),
                      'This is the main photo now.',
                    ),
                }
              : undefined
          }
          onClose={() => setLooking(undefined)}
        />
      )}
    </>
  );
}

const useStyles = themedStyles((colors) => ({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
  },
  // Over the photo, and back on the way up.
  close: {
    alignSelf: 'flex-end',
    width: touch.min,
    height: touch.min,
    borderRadius: touch.min / 2,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
  },
  photos: { marginHorizontal: -20 },
  heading: { marginTop: 16, flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  h2: {
    flex: 1,
    // Level with the pencil.
    paddingVertical: (touch.min - 30) / 2,
    fontFamily: type.heading,
    fontSize: 24,
    lineHeight: 30,
    color: colors.ink,
  },
  pencil: {
    width: touch.min,
    height: touch.min,
    marginRight: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  worth: { fontFamily: type.body, fontSize: 15, lineHeight: 21, color: colors.muted },
  part: { marginTop: 22 },
  title: { fontFamily: type.semibold, fontSize: 18, lineHeight: 26, color: colors.ink },
  hint: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  fill: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.green,
    backgroundColor: colors.white,
  },
  fillText: { fontFamily: type.semibold, fontSize: 16, color: colors.green },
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
    backgroundColor: colors.greenTint,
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
  label: { fontFamily: type.semibold, fontSize: 15, color: colors.ink },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontFamily: type.body,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.white,
  },
  sellBox: {
    marginTop: 16,
    padding: 14,
    borderRadius: 14,
    backgroundColor: colors.saleWash,
    gap: 10,
  },
  youGet: { fontFamily: type.semibold, fontSize: 14, color: colors.green },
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
}));
