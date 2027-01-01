// Selling a thing at home themselves, in our shop or on their own account elsewhere: the part of its page that leads there, and
// saying that it sold.
import {
  canSellMyself,
  homeSaleOf,
  homeSaleState,
  homeSaleWords,
  shippingText,
  OTHER_SITE,
  postedOn,
  marketName,
  soldText,
  type MyItem,
  type SiteChoice,
} from '@storage/api';
import { formatCents, type Marketplace } from '@storage/core';
import { radii, touch } from '@storage/ui';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { TextInput, View } from 'react-native';
import { LinkRow } from '@/components/link-row';
import { PartHeading } from '@/components/part-heading';
import { PriceField } from '@/components/price-field';
import { Body, Button } from '@/components/primitives';
import { Group, Pill } from '@/components/shop-filters';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

/** Its sale in our shop, while that is still going on. */
function goingSale(item: MyItem) {
  const sale = homeSaleOf(item);
  return sale && ['to_send', 'sent', 'problem'].includes(homeSaleState(sale)) ? sale : null;
}

/** They sold it themselves: then that is the news on its page, and not a line at the end. */
export const soldMyself = (item: MyItem) => !!item.own_sale || !!goingSale(item);

export function SellMyself({
  item,
  beforeLeaving,
  onBack,
}: {
  item: MyItem;
  /** Saves what was typed: the words to post come from it. */
  beforeLeaving: () => Promise<void>;
  onBack: () => Promise<unknown>;
}) {
  const left = useRef(false);
  const back = useRef(onBack);
  useEffect(() => {
    back.current = onBack;
  });
  useFocusEffect(
    useCallback(() => {
      if (left.current) back.current().catch(() => undefined);
      left.current = false;
    }, []),
  );
  const on = postedOn(item);
  const going = goingSale(item);
  const listing = item.home_listing;
  if (!canSellMyself(item) && !item.own_sale && !on && !going) return null;

  async function open() {
    try {
      await beforeLeaving();
    } catch {
      // The page says so when it is closed.
      return;
    }
    left.current = true;
    router.push({ pathname: '/sell-myself/[id]', params: { id: item.id } });
  }

  const inShop =
    listing && !listing.blocked_reason
      ? `In our shop for ${formatCents(listing.price_cents)}, ${shippingText(listing.shipping_cents)}`
      : null;
  const sold = soldMyself(item);
  const words = going && homeSaleWords(going);
  return (
    <View style={{ gap: 10 }}>
      {sold && <PartHeading icon="money" title="You sold it" />}
      <LinkRow
        flat={!sold}
        icon={sold ? undefined : 'money'}
        label={
          words?.title ??
          (item.own_sale
            ? soldText(item.own_sale)
            : (inShop ?? (on ? `On ${on}` : 'Put it up for sale')))
        }
        detail={
          words?.next ??
          (item.own_sale
            ? undefined
            : inShop
              ? on
                ? `Also on ${on}.`
                : 'Change it, or post it on other sites too.'
              : on
                ? 'Sell it in our shop too, post it on more sites, or say that it sold.'
                : 'In the STOR.IST shop or on other sites')
        }
        mark={sold && on ? `Still on ${on}. Take it down there.` : undefined}
        onPress={() => void open()}
      />
    </View>
  );
}

/** A name for a site that is not in the list. */
export function SiteNameField({
  value,
  onChange,
}: {
  value: string;
  onChange: (name: string) => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <TextInput
      accessibilityLabel="Name of the site"
      value={value}
      onChangeText={onChange}
      maxLength={40}
      placeholder="Name of the site, or who bought it"
      placeholderTextColor={colors.muted}
      style={styles.input}
    />
  );
}

/** Where it sold and for how much. Both may be left out. */
export function SoldForm({
  item,
  sites,
  busy,
  onSold,
  onCancel,
}: {
  item: MyItem;
  sites: Marketplace[];
  busy: boolean;
  onSold: (sale: { price: number | null; site: SiteChoice | null }) => void;
  onCancel: () => void;
}) {
  // Where it is posted first: it most likely sold there.
  const choices = [
    ...item.posts.map((p) => ({
      key: p.id,
      label: marketName(p) ?? '',
      site: { marketplace: p.marketplace, siteName: p.site_name },
    })),
    ...sites
      .filter((s) => s.slug === OTHER_SITE || !item.posts.some((p) => p.marketplace === s.slug))
      .map((s) => ({ key: s.slug, label: s.name, site: { marketplace: s.slug, siteName: null } })),
  ];
  const [where, setWhere] = useState(item.posts.length === 1 ? item.posts[0]?.id : undefined);
  const [price, setPrice] = useState<number | null>(null);
  const [name, setName] = useState('');
  const other = where === OTHER_SITE;

  function sold() {
    const site = choices.find((c) => c.key === where)?.site ?? null;
    const typed = name.trim();
    onSold({
      price,
      site: !other ? site : typed ? { marketplace: OTHER_SITE, siteName: typed } : null,
    });
  }

  return (
    <View style={{ gap: 16 }}>
      <PriceField label="What it sold for" value={price} onChange={setPrice} min={0} optional />
      <Group title="Where it sold">
        {choices.map((c) => (
          <Pill
            key={c.key}
            label={c.label}
            on={where === c.key}
            onPress={() => setWhere(where === c.key ? undefined : c.key)}
          />
        ))}
      </Group>
      {other && <SiteNameField value={name} onChange={setName} />}
      <Body muted>
        It leaves its place and moves to Sold on My stuff. The money is between you and the buyer.
      </Body>
      <Button label="It sold" busy={busy} onPress={sold} />
      <Button label="Cancel" variant="secondary" onPress={onCancel} />
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  input: {
    minHeight: touch.min,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    backgroundColor: colors.white,
    fontFamily: type.body,
    fontSize: 16,
    color: colors.ink,
  },
}));
