// One thing for sale: photos, price, and paying for it on Stripe's page. Not for their own.
import {
  getReturnWindowDays,
  getSendingDays,
  getStorefrontItem,
  listingPhotoUrl,
  shippingText,
  startCheckout,
  whichAreMine,
  type StorefrontItem,
} from '@storage/api';
import { conditionInfo, conditionText, formatCents, sizeText } from '@storage/core';
import { radii, touch } from '@storage/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Image } from 'expo-image';
import { BoxIcon } from '@/components/item-icon';
import { LegalButton } from '@/components/legal-button';
import { PhotoViewer } from '@/components/photo-viewer';
import { Body, Button, ErrorText } from '@/components/primitives';
import { SlidingPage } from '@/components/slide-away';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { shopPhotos } from '@/lib/shop-photos';
import { openStripe } from '@/lib/stripe';
import { serverUrl, supabase } from '@/lib/supabase';
import { themedStyles, useColors } from '@/lib/theme';

export default function ShopItem() {
  const colors = useColors();
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const userId = useSession().session?.user.id;
  const [mine, setMine] = useState(false);
  const [item, setItem] = useState<StorefrontItem | null>();
  const [returnDays, setReturnDays] = useState(0);
  const [days, setDays] = useState<Awaited<ReturnType<typeof getSendingDays>>>();
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false);
  /** The photo they tapped. */
  const [looking, setLooking] = useState<number>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!userId) return;
    Promise.all([getStorefrontItem(supabase, id), whichAreMine(supabase, userId, [id])])
      .then(([found, own]) => {
        setMine(own.has(id));
        setItem(found);
      })
      .catch(() => setError('Could not open this thing. Close it and try again.'));
    // Without it, the page says nothing about returns.
    getReturnWindowDays(supabase)
      .then(setReturnDays)
      .catch(() => undefined);
    getSendingDays(supabase)
      .then(setDays)
      .catch(() => undefined);
  }, [id, userId]);

  async function buy() {
    setBusy(true);
    setError(undefined);
    try {
      await openStripe(await startCheckout(supabase, id));
    } catch (e) {
      setError(plainError(e, 'Could not open the payment page. Try again.'));
      setBusy(false);
      return;
    }
    // Stripe tells us about the payment a moment after its page closes.
    try {
      for (let i = 0; i < 4; i++) {
        if (!(await getStorefrontItem(supabase, id))) {
          setGone(true);
          break;
        }
        if (i < 3) await new Promise((r) => setTimeout(r, 1500));
      }
    } catch {
      // The email tells the buyer either way.
    } finally {
      setBusy(false);
    }
  }

  // Its owner sends it, and it never comes to us.
  const shipping = item?.shipping_cents ?? null;

  return (
    <>
      <SlidingPage
        color={colors.white}
        contentStyle={{ gap: 14 }}
        header={
          <View style={styles.top}>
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
        }
      >
        {item === undefined && !error && <ActivityIndicator color={colors.green} />}
        {item === null && <Body>Sorry, that just sold.</Body>}
        {item && (
          <>
            {item.photos.length === 0 ? (
              <View style={[styles.photo, styles.noPhoto]}>
                <BoxIcon size={72} color={colors.saleOrange} />
              </View>
            ) : (
              item.photos.map((p, i) => (
                <Pressable
                  key={p}
                  accessibilityRole="button"
                  accessibilityLabel={`Look closer: ${item.title}, photo ${i + 1}`}
                  onPress={() => setLooking(i)}
                >
                  <Image
                    source={{ uri: listingPhotoUrl(serverUrl, p) }}
                    style={styles.photo}
                    contentFit="cover"
                    accessible={false}
                    accessibilityLabel=""
                  />
                </Pressable>
              ))
            )}
            <Text accessibilityRole="header" style={styles.title}>
              {item.title}
            </Text>
            <View>
              <Text style={styles.price}>{formatCents(item.price)}</Text>
              {shipping !== null && <Body muted>{`plus ${shippingText(shipping)}`}</Body>}
            </View>
            <View style={{ gap: 2 }}>
              <Body>{conditionText(item.condition, item.condition_note)}</Body>
              <Body muted>{conditionInfo(item.condition).meaning}</Body>
            </View>
            {item.description && <Body>{item.description}</Body>}
            <View style={{ gap: 4 }}>
              {(
                [
                  ['Category', item.category_name],
                  ['Brand', item.brand],
                  ['Model', item.model],
                  ['Colour', item.color],
                  ['Size', sizeText(item)],
                ] as const
              ).map(
                ([name, value]) =>
                  value && (
                    <View key={name} style={{ flexDirection: 'row', gap: 12 }}>
                      <View style={{ width: 80 }}>
                        <Body muted>{name}</Body>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Body>{value}</Body>
                      </View>
                    </View>
                  ),
              )}
            </View>
            {mine ? (
              <>
                <Text style={styles.gone}>
                  This is yours, so you cannot buy it. Other people see a button to buy it here.
                </Text>
                <Button
                  label="Open it in My stuff"
                  variant="secondary"
                  onPress={() => router.push({ pathname: '/item/[id]', params: { id } })}
                />
              </>
            ) : gone ? (
              <Text accessibilityRole="alert" style={styles.gone}>
                {shipping === null
                  ? 'This is now sold. If you paid, we are emailing you a link to book a time to collect it.'
                  : 'This is now sold. If you paid, we are emailing you a link to your order. Its owner sends it to you.'}
              </Text>
            ) : (
              <Button
                label={`Buy for ${formatCents(item.price + (shipping ?? 0))}`}
                busy={busy}
                onPress={() => void buy()}
              />
            )}
          </>
        )}
        {error && <ErrorText>{error}</ErrorText>}
        {item && !gone && !mine && (
          <>
            <Body muted>By buying it you agree to our buyer terms.</Body>
            <LegalButton kind="buyer_terms" label="Buyer terms" />
          </>
        )}
        {item && shipping !== null && (
          <Body muted>
            Sold by its owner, who sends it to you anywhere in Canada
            {days ? ` within ${days.home_ship_days} days` : ''}. If it does not come, you get your
            money back.
            {days
              ? ` If something is wrong, tell us on your order page within ${days.home_arrive_days} days after it was sent.`
              : ''}{' '}
            You cannot return it because you changed your mind.
          </Body>
        )}
        {item && shipping === null && (
          <Body muted>
            Collect it from us{item.pickup_city ? ` in ${item.pickup_city}` : ''}, at a time you
            book after paying.
            {returnDays > 0 &&
              ` Return it within ${returnDays} ${returnDays === 1 ? 'day' : 'days'} of collecting it for a full refund.`}
          </Body>
        )}
      </SlidingPage>
      {item && looking !== undefined && (
        <PhotoViewer
          title={item.title}
          photos={shopPhotos(item)}
          start={looking}
          onClose={() => setLooking(undefined)}
        />
      )}
    </>
  );
}

const useStyles = themedStyles((colors) => ({
  top: { flexDirection: 'row', justifyContent: 'flex-end' },
  close: {
    width: touch.min,
    height: touch.min,
    borderRadius: touch.min / 2,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photo: { width: '100%', aspectRatio: 4 / 3, borderRadius: radii.lg },
  noPhoto: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.saleTint },
  title: { fontFamily: type.heading, fontSize: 24, lineHeight: 29, color: colors.ink },
  price: { fontFamily: type.bold, fontSize: 22, color: colors.ink },
  gone: {
    padding: 14,
    borderRadius: radii.md,
    backgroundColor: colors.greenTint,
    fontFamily: type.semibold,
    fontSize: 15,
    lineHeight: 21,
    color: colors.greenDark,
  },
}));
