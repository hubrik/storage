// One thing another customer is selling: photos, price, and paying for it on Stripe's page.
import {
  getReturnWindowDays,
  getStorefrontItem,
  listingPhotoUrl,
  startCheckout,
  type StorefrontItem,
} from '@storage/api';
import { conditionInfo, conditionText, formatCents, sizeText } from '@storage/core';
import { radii, touch } from '@storage/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Image } from 'expo-image';
import { BoxIcon } from '@/components/item-icon';
import { PhotoViewer } from '@/components/photo-viewer';
import { Body, Button, ErrorText } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { shopPhotos } from '@/lib/shop-photos';
import { openStripe } from '@/lib/stripe';
import { serverUrl, supabase } from '@/lib/supabase';
import { themedStyles, useColors } from '@/lib/theme';

export default function ShopItem() {
  const colors = useColors();
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [item, setItem] = useState<StorefrontItem | null>();
  const [returnDays, setReturnDays] = useState(0);
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false);
  /** The photo they tapped. */
  const [looking, setLooking] = useState<number>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    getStorefrontItem(supabase, id)
      .then(setItem)
      .catch(() => setError('Could not open this thing. Close it and try again.'));
    // Without it, the page says nothing about returns.
    getReturnWindowDays(supabase)
      .then(setReturnDays)
      .catch(() => undefined);
  }, [id]);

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

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: colors.white }}>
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
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 0, gap: 14 }}>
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
            <Text style={styles.price}>{formatCents(item.price)}</Text>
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
            {gone ? (
              <Text accessibilityRole="alert" style={styles.gone}>
                This is now sold. If you paid, we are emailing you a link to book a time to collect
                it.
              </Text>
            ) : (
              <Button
                label={`Buy for ${formatCents(item.price)}`}
                busy={busy}
                onPress={() => void buy()}
              />
            )}
          </>
        )}
        {error && <ErrorText>{error}</ErrorText>}
        {item && (
          <Body muted>
            Collect it from us{item.pickup_city ? ` in ${item.pickup_city}` : ''}, at a time you
            book after paying.
            {returnDays > 0 &&
              ` Return it within ${returnDays} ${returnDays === 1 ? 'day' : 'days'} of collecting it for a full refund.`}
          </Body>
        )}
      </ScrollView>
      {item && looking !== undefined && (
        <PhotoViewer
          title={item.title}
          photos={shopPhotos(item)}
          start={looking}
          onClose={() => setLooking(undefined)}
        />
      )}
    </SafeAreaView>
  );
}

const useStyles = themedStyles((colors) => ({
  top: { flexDirection: 'row', justifyContent: 'flex-end', padding: 20, paddingBottom: 12 },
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
