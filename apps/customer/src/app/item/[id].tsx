// One item: photos, name and notes, and what should happen to it.
import {
  binTitle,
  categoryName,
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
  getMyItem,
  giveThing,
  homeSaleOf,
  itemName,
  keepStored,
  listCategories,
  moveCollection,
  photoUrls,
  placeName,
  postedOn,
  pricesFromEstimate,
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
  tagText,
  THING_TAGS,
  windowLabel,
  type ThingTag,
} from '@storage/core';
import { radii, touch } from '@storage/ui';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { AddPhotoSheet } from '@/components/add-photo-sheet';
import { AiQuestion } from '@/components/ai-help';
import { goBack } from '@/components/back-screen';
import { CategoryField } from '@/components/category-field';
import { ConditionField } from '@/components/condition-field';
import { Confirm } from '@/components/confirm';
import { DeleteThing } from '@/components/delete-thing';
import { LineIcon, type LineIconName } from '@/components/line-icon';
import { OwnThing } from '@/components/own-thing';
import { PartButtons } from '@/components/part-buttons';
import { PartHeading } from '@/components/part-heading';
import { PhotoViewer } from '@/components/photo-viewer';
import { Body } from '@/components/primitives';
import { SellMyself } from '@/components/sell-myself';
import { PriceField } from '@/components/price-field';
import { TimeChoices } from '@/components/time-choices';
import { WhoseThingSection } from '@/components/whose-thing';
import { ThingTags } from '@/components/thing-tags';
import { ThingPhoto } from '@/components/thing-photo';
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

/** A message shows next to the thing it is about, never off screen at the top. */
type Message = {
  where: 'photos' | 'tags' | 'suggest' | 'home' | 'action';
  text: string;
  ok?: boolean;
};

/** What the buttons under the photos open. */
type Part = 'find' | 'move' | 'label' | 'tag' | 'about' | 'price' | 'sell' | 'notes' | 'delete';
const PARTS: { key: Part; label: string; icon: LineIconName }[] = [
  { key: 'find', label: 'Find it', icon: 'find' },
  { key: 'move', label: 'Move it', icon: 'move' },
  { key: 'label', label: 'Label it', icon: 'qr' },
  { key: 'tag', label: 'Tag it', icon: 'tag' },
  { key: 'about', label: 'About it', icon: 'info' },
  { key: 'price', label: 'Price it', icon: 'money' },
  { key: 'sell', label: 'Sell it', icon: 'shop' },
  { key: 'notes', label: 'Add Notes', icon: 'note' },
  { key: 'delete', label: 'Delete it', icon: 'trash' },
];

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
  /** What is open in place of the photos and buttons. */
  const [part, setPart] = useState<Part>();
  const [minPrice, setMinPrice] = useState(100);
  const [categories, setCategories] = useState<Category[]>([]);
  /** Which photo they are looking at. */
  const [looking, setLooking] = useState<number>();
  /** Whether they are choosing where a new photo comes from. */
  const [addingPhoto, setAddingPhoto] = useState(false);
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

  // The back button of an Android phone goes back to the buttons first.
  useEffect(() => {
    if (Platform.OS !== 'android' || !part) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setPart(undefined);
      return true;
    });
    return () => back.remove();
  }, [part]);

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
  const main = pictures[0];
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
  const estimated = pricesFromEstimate(item.estimated_value, least);
  const lowest =
    details.lowestPrice != null && details.askingPrice != null
      ? Math.min(details.lowestPrice, details.askingPrice)
      : details.lowestPrice;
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

  // Everything someone may do with it has its button, also when it has to wait: it says why.
  const here = !item.own_sale && !['sold', 'handed_over'].includes(item.status);
  const may: Record<Part, boolean> = {
    find: here,
    move: here && (editable || (own && (belongs?.can_move ?? false))),
    label: editable,
    tag: editable,
    about: true,
    price: editable,
    sell:
      (editable && openings.selling) ||
      (canManage && (!!item.own_sale || !!homeSaleOf(item) || !!postedOn(item))),
    notes: editable,
    delete: editable || (canManage && canDelete(item)),
  };
  const buttons = PARTS.filter((b) => may[b.key]);
  const opened = buttons.find((b) => b.key === part);
  const shown = opened?.key;
  const comingHome = ['return_requested', 'ready'].includes(item.status);

  /** Another part, or the buttons again. */
  function open(next?: Part) {
    setPart(next);
    setMessage(undefined);
    setAsking(false);
    page.current?.scrollTo({ y: 0, animated: false });
  }

  const book = (windowId: string) =>
    bookCollection(supabase, { bookingId: Crypto.randomUUID(), windowId, itemIds: [id] });

  function sell() {
    if (price == null || floor == null) return;
    void run('action', () =>
      sellItem(supabase, id, { listPrice: price, floorPrice: Math.min(floor, price) }),
    );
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

  const suggestions = canManage ? (
    <>
      {canSuggest && (
        <View style={{ marginBottom: 12, gap: 8 }}>
          {suggestion ? (
            <View accessibilityLiveRegion="polite" style={styles.homeBox}>
              <Text style={styles.choiceLabel}>{suggestion.title}</Text>
              <Text style={styles.homeText}>{suggestion.description}</Text>
              {guess && <Text style={styles.homeText}>{guess}</Text>}
              {suggestion.marks && <Text style={styles.homeText}>Marks: {suggestion.marks}</Text>}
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
              <Text style={styles.choiceSub}>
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
                style={styles.secondary}
              >
                <Text style={styles.secondaryText}>
                  {suggesting ? 'Looking at the photo…' : 'Suggest from the photo'}
                </Text>
              </Pressable>
              <Text style={styles.choiceSub}>
                Fills in the prices, replacement cost, condition and more for you to check. Sends
                the photos of this thing to an AI service (Anthropic).
              </Text>
            </>
          )}
          {messageAt('suggest')}
        </View>
      )}
    </>
  ) : null;
  const saving = (
    <>
      {details.error ? (
        <Text accessibilityRole="alert" style={[styles.error, { marginTop: 8 }]}>
          {details.error}
        </Text>
      ) : (
        <Text accessibilityLiveRegion="polite" style={styles.small}>
          {details.status === 'saving'
            ? 'Saving…'
            : details.status === 'saved'
              ? 'Saved.'
              : 'Changes save as you type.'}
        </Text>
      )}
    </>
  );

  return (
    <>
      <SlidingPage
        ref={page}
        color={colors.white}
        keyboardDismissMode="on-drag"
        header={
          <>
            <View style={styles.header}>
              <View style={styles.heading}>
                <Text accessibilityRole="header" style={styles.h2}>
                  {name}
                </Text>
                {theirs && item.estimated_value != null && (
                  <Text style={styles.small}>
                    {item.estimated_value === 0
                      ? 'We estimate it would not sell for much'
                      : `Estimated value ${formatCents(item.estimated_value)}`}
                  </Text>
                )}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={() => void close()}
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
                  <Text style={styles.choiceSub}>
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

        {!opened && (canManage || item.photos.length > 0) && (
          <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {pictures.map((ph, i) => {
                const url = urls[smallest(ph)];
                if (!url) return null;
                const isMain = ph.id === main?.id;
                return (
                  <Pressable
                    key={ph.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${isMain ? 'Main photo' : 'Photo'} of ${itemName(item)}`}
                    onPress={() => setLooking(i)}
                    style={styles.photo}
                  >
                    <ThingPhoto photo={{ url, path: smallest(ph) }} icon={40} color={p.fg} />
                    {isMain && item.photos.length > 1 && (
                      <View style={styles.mainMark}>
                        <LineIcon name="check" size={14} color={colors.white} />
                      </View>
                    )}
                  </Pressable>
                );
              })}
              {editable && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Add a photo"
                  disabled={busy}
                  onPress={() => setAddingPhoto(true)}
                  style={styles.addPhoto}
                >
                  <LineIcon name="plus" size={32} color={colors.green} />
                </Pressable>
              )}
            </ScrollView>
          </>
        )}
        {editable && !opened && item.photos.length > 1 && (
          <Text style={[styles.choiceSub, { marginTop: 8 }]}>
            Tap a photo to see it bigger, or to make it the main one in your list.
          </Text>
        )}
        {!opened && messageAt('photos')}

        {!opened && <PartButtons parts={buttons} onOpen={open} />}
        {opened && (
          <>
            <Pressable accessibilityRole="button" onPress={() => open()} style={styles.back}>
              <LineIcon name="back" />
              <Text style={styles.backText}>Back</Text>
            </Pressable>
            <View style={{ marginBottom: 12 }}>
              <PartHeading icon={opened.icon} title={opened.label} />
            </View>
          </>
        )}

        {own && (shown === 'find' || shown === 'move' || shown === 'label') && (
          <OwnThing
            part={shown}
            onPart={open}
            item={item}
            name={name}
            canManage={canManage}
            canMove={belongs?.can_move ?? false}
            beforeLeaving={flush}
            onChanged={() => getMyItem(supabase, id).then(show)}
            // Just under the top part, which comes back on the way up.
            onResult={(part) =>
              start.current?.measureInWindow((_x, from) =>
                part.measureInWindow((_left, to) =>
                  page.current?.scrollTo({ y: Math.max(0, to - from), animated: true }),
                ),
              )
            }
          />
        )}
        {!own && shown === 'find' && (
          <Body>{[p.label, placeName(item)].filter(Boolean).join(' · ')}</Body>
        )}
        {!own && shown === 'label' && (
          <Body muted>We label what we store, so there is nothing for you to do.</Body>
        )}
        {!own && shown === 'move' && !changeable && (
          <Body muted>
            {comingHome
              ? 'It is coming home already. The top of this page says how and when.'
              : 'You can bring it home from here once we have it in storage.'}
          </Body>
        )}
        {shown === 'move' && changeable && (
          <>
            <View style={[styles.sellBox, { backgroundColor: colors.greenWash }]}>
              <Text style={styles.choiceSub}>
                Bring it home: pick a time to collect it{where}. We have it ready in the collection
                locker.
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
                  <Text style={styles.choiceSub}>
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
            {messageAt('action')}
            {asking ? (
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
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ busy, disabled: busy }}
                disabled={busy}
                onPress={() => {
                  setMessage(undefined);
                  setAsking(true);
                }}
                style={styles.primary}
              >
                {busy ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <Text style={styles.primaryText}>
                    {slot ? 'Book this time' : 'Bring it home'}
                  </Text>
                )}
              </Pressable>
            )}
          </>
        )}

        {shown === 'tag' && (
          <>
            <ThingTags on={item.tags} onToggle={(tag) => void toggleTag(tag)} />
            {messageAt('tags')}
          </>
        )}

        {shown === 'about' && !canManage && (
          <>
            <View style={{ gap: 6 }}>
              {[
                categoryName(categories, item.category, item.kind),
                makeText({ brand: item.brand ?? undefined, model: item.model ?? undefined }),
                item.tags.length > 0 ? `Tags: ${tagText(item.tags)}` : null,
                item.color,
                item.condition && `${conditionInfo(item.condition).label} condition`,
                item.condition_note,
                item.replacement_cost && `${formatCents(item.replacement_cost)} to buy again, new`,
                item.description,
              ]
                .filter(Boolean)
                .map((line) => (
                  <Text key={line} style={styles.homeText}>
                    {line}
                  </Text>
                ))}
              <Text style={styles.choiceSub}>
                {belongs && !belongs.can_move
                  ? `${owner} lets you look at this. Ask them if something should change.`
                  : `This belongs to ${owner}. Ask them if something should change.`}
              </Text>
            </View>
          </>
        )}
        {shown === 'about' && editable && (
          <>
            {suggestions}
            <Text style={styles.label} nativeID="name-label">
              Name
            </Text>
            <TextInput
              accessibilityLabelledBy="name-label"
              accessibilityLabel="Name"
              value={details.title}
              onChangeText={(title) => details.change({ title })}
              onBlur={details.leaveTitle}
              maxLength={120}
              placeholder="What is it?"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />
            {!item.listed_at && (
              <View style={{ marginTop: 12, gap: 12 }}>
                <CategoryField
                  categories={categories}
                  value={details.category}
                  kind={details.kind}
                  onChange={details.change}
                />
                <View>
                  <Text style={styles.label} nativeID="brand-label">
                    Brand
                  </Text>
                  <TextInput
                    accessibilityLabelledBy="brand-label"
                    accessibilityLabel="Brand"
                    value={details.brand}
                    onChangeText={(brand) => details.change({ brand })}
                    maxLength={60}
                    placeholder="If it has one"
                    placeholderTextColor={colors.muted}
                    style={styles.input}
                  />
                </View>
                <View>
                  <Text style={styles.label} nativeID="model-label">
                    Model
                  </Text>
                  <TextInput
                    accessibilityLabelledBy="model-label"
                    accessibilityLabel="Model"
                    value={details.model}
                    onChangeText={(model) => details.change({ model })}
                    maxLength={80}
                    placeholder="If you know it"
                    placeholderTextColor={colors.muted}
                    style={styles.input}
                  />
                </View>
                <View>
                  <Text style={styles.label} nativeID="colour-label">
                    Colour
                  </Text>
                  <TextInput
                    accessibilityLabelledBy="colour-label"
                    accessibilityLabel="Colour"
                    value={details.color}
                    onChangeText={(color) => details.change({ color })}
                    maxLength={60}
                    placeholder="Such as red and grey"
                    placeholderTextColor={colors.muted}
                    style={styles.input}
                  />
                </View>
                <ConditionField
                  value={details.condition}
                  onChange={(condition) => details.change({ condition })}
                />
                <View>
                  <Text style={styles.label} nativeID="marks-label">
                    Marks and faults
                  </Text>
                  <TextInput
                    accessibilityLabelledBy="marks-label"
                    accessibilityLabel="Marks and faults"
                    value={details.conditionNote}
                    onChangeText={(conditionNote) => details.change({ conditionNote })}
                    maxLength={500}
                    placeholder="Scratches, dents, missing parts"
                    placeholderTextColor={colors.muted}
                    multiline
                    style={[
                      styles.input,
                      { minHeight: 76, textAlignVertical: 'top', paddingTop: 12 },
                    ]}
                  />
                </View>
              </View>
            )}
            {saving}
          </>
        )}
        {shown === 'about' && canManage && !editable && !belongs?.whose && (
          <Body>{[p.label, item.description].filter(Boolean).join(' · ')}</Body>
        )}
        {shown === 'about' && (
          <>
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
          </>
        )}

        {shown === 'price' && (
          <>
            {suggestions}
            <View style={{ gap: 12 }}>
              <View style={{ gap: 6 }}>
                <PriceField
                  label="Replacement cost"
                  value={details.replacementCost}
                  optional
                  onChange={(replacementCost) => details.change({ replacementCost })}
                />
                <Text style={styles.choiceSub}>
                  What it would cost to buy it again, new. Buyers never see this.
                </Text>
              </View>
              {!item.listed_at && item.status !== 'for_sale' && (
                <>
                  <PriceField
                    label="Asking price"
                    value={details.askingPrice}
                    guess={estimated?.listPrice}
                    min={least}
                    optional
                    onChange={(askingPrice) => {
                      details.change({ askingPrice });
                      if (askingPrice != null) setAskedPrice(askingPrice);
                    }}
                  />
                  <View style={{ gap: 6 }}>
                    <PriceField
                      label="Lowest price"
                      value={lowest}
                      guess={
                        estimated && Math.min(estimated.floorPrice, details.askingPrice ?? Infinity)
                      }
                      min={least}
                      max={details.askingPrice ?? undefined}
                      optional
                      onChange={(lowestPrice) => {
                        details.change({ lowestPrice });
                        if (lowestPrice != null) setAskedFloor(lowestPrice);
                      }}
                    />
                    <Text style={styles.choiceSub}>
                      {estimated && (details.askingPrice == null || details.lowestPrice == null)
                        ? 'Prices in grey are our estimate. Type your own to change them. '
                        : ''}
                      {own
                        ? 'What you would ask for it, and the least you would take.'
                        : 'What you would ask for it, and the least you would take. It is not for sale until you choose Sell it.'}
                    </Text>
                  </View>
                </>
              )}
            </View>
            {(item.listed_at || item.status === 'for_sale') && (
              <Text style={[styles.choiceSub, { marginTop: 12 }]}>
                It is for sale. Its price is under Sell it.
              </Text>
            )}
            {saving}
          </>
        )}

        {shown === 'notes' && (
          <>
            <Text style={styles.label} nativeID="notes-label">
              {own ? 'Notes' : 'Notes for buyers'}
            </Text>
            <TextInput
              accessibilityLabelledBy="notes-label"
              accessibilityLabel={own ? 'Notes' : 'Notes for buyers'}
              value={details.description}
              onChangeText={(description) => details.change({ description })}
              maxLength={2000}
              placeholder={
                own ? 'Size, age, anything to remember' : 'Size, age, anything a buyer should know'
              }
              placeholderTextColor={colors.muted}
              multiline
              style={[styles.input, { minHeight: 96, textAlignVertical: 'top', paddingTop: 12 }]}
            />
            {saving}
          </>
        )}

        {shown === 'sell' && (
          <>
            <SellMyself
              item={item}
              beforeLeaving={flush}
              onBack={() => getMyItem(supabase, id).then(show)}
            />
            {changeable && (
              <>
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
                      {formatCents(sellerShare(price, commissionBps))} after the{' '}
                      {commissionBps / 100}% selling fee
                    </Text>
                  )}
                  <PriceField
                    label="Lowest price you would take"
                    value={floor != null && price != null ? Math.min(floor, price) : floor}
                    min={minPrice}
                    max={price ?? undefined}
                    onChange={setAskedFloor}
                  />
                  <Text style={styles.choiceSub}>
                    We never sell for less than this.{' '}
                    {owner
                      ? `The money goes to ${owner}: off their bill first, then to them.`
                      : 'Your share comes off your bill first, then goes to you.'}
                    {minPrice > 100 &&
                      ` We sell things for ${formatCents(minPrice)} or more. Put smaller things together and sell them as one lot.`}
                  </Text>
                </View>
                {messageAt('action')}
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ busy, disabled: busy || priceMissing }}
                  disabled={busy || priceMissing}
                  onPress={sell}
                  style={[styles.primary, priceMissing && { opacity: 0.6 }]}
                >
                  {busy ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={styles.primaryText}>
                      {price == null
                        ? 'Type a price first'
                        : item.status === 'for_sale'
                          ? `Update price to ${formatCents(price)}`
                          : `Sell it for ${formatCents(price)}`}
                    </Text>
                  )}
                </Pressable>
                {item.status === 'for_sale' ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => void run('action', () => withdrawItem(supabase, id))}
                    style={[styles.secondary, { marginTop: 10 }]}
                  >
                    <Text style={styles.secondaryText}>Take it off sale</Text>
                  </Pressable>
                ) : (
                  <Text style={[styles.choiceSub, { marginTop: 8 }]}>
                    We check it, then put it in the shop.
                  </Text>
                )}
              </>
            )}
            {!own && !changeable && editable && (
              <Body muted>
                {comingHome
                  ? 'It is coming home. Once it is there, you can sell it yourself.'
                  : 'We can sell it for you once we have it in storage.'}
              </Body>
            )}
          </>
        )}

        {shown === 'delete' &&
          (canDelete(item) ? (
            <DeleteThing
              key={item.id}
              item={item}
              asked
              onKeep={() => open()}
              onDeleted={() => {
                // What was typed has nowhere to go any more.
                details.discard();
                goBack();
              }}
            />
          ) : (
            <Body muted>
              {comingHome
                ? 'We still have it. Once it is home, you can delete it.'
                : 'We have it in storage, so it cannot be deleted. Bring it home first, under Move it.'}
            </Body>
          ))}
      </SlidingPage>
      {addingPhoto && <AddPhotoSheet onPick={addPhoto} onClose={() => setAddingPhoto(false)} />}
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
  header: { flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  // Puts the first line of the name level with the close button.
  heading: { flex: 1, paddingTop: (touch.min - 26) / 2 },
  h2: { fontFamily: type.heading, fontSize: 22, lineHeight: 26, color: colors.ink },
  small: { marginTop: 4, fontFamily: type.body, fontSize: 13, color: colors.muted },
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
  photo: { overflow: 'hidden', width: 112, height: 112, borderRadius: radii.md },
  mainMark: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    padding: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.green,
  },
  addPhoto: {
    width: 112,
    height: 112,
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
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
  back: {
    alignSelf: 'flex-start',
    marginBottom: -12,
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingRight: 12,
  },
  backText: { fontFamily: type.semibold, fontSize: 16, color: colors.ink },
  choiceLabel: { fontFamily: type.semibold, fontSize: 15, color: colors.ink },
  choiceSub: { fontFamily: type.body, fontSize: 13, lineHeight: 18, color: colors.muted },
  sellBox: {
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
