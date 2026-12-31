// Selling a thing at home in our own shop: what buyers read, the price and the shipping; and once it is
// sold, where to send it and that it is on its way.
import {
  addressLines,
  cancelOwnThingSale,
  homeSaleState,
  homeSaleWords,
  homeSellerGets,
  listOwnThing,
  sendOwnThing,
  startHomeListing,
  type Category,
  type HomeSale,
  type HomeSaleRules,
  type MyItem,
} from '@storage/api';
import { formatCents } from '@storage/core';
import { radii } from '@storage/ui';
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { ConditionField } from '@/components/condition-field';
import { PriceField } from '@/components/price-field';
import { Body, Button, Field, Outcome } from '@/components/primitives';
import { Group, Pill } from '@/components/shop-filters';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { tapped } from '@/lib/tap';
import { themedStyles } from '@/lib/theme';

export function ShopForm({
  item,
  rules,
  categories,
  onDone,
}: {
  item: MyItem;
  rules: HomeSaleRules;
  categories: Category[];
  onDone: () => void;
}) {
  const styles = useStyles();
  const [start] = useState(() => startHomeListing(item));
  const [title, setTitle] = useState(start.title);
  const [description, setDescription] = useState(start.description);
  const [category, setCategory] = useState(item.category);
  const [condition, setCondition] = useState(item.condition);
  const [price, setPrice] = useState(start.price);
  const [shipping, setShipping] = useState(start.shipping);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  if (item.photos.length === 0)
    return <Body>Buyers want to see it, so add a photo on its page first.</Body>;

  async function save() {
    if (!title.trim()) return setProblem('Say what it is.');
    if (!category) return setProblem('Choose what kind of thing it is.');
    if (!condition) return setProblem('Say what condition it is in.');
    if (price === null) return setProblem('Set a price.');
    if (shipping === null) return setProblem('Say what shipping costs. Type 0 if it is free.');
    setBusy(true);
    setProblem(undefined);
    try {
      await listOwnThing(supabase, item.id, {
        title,
        description,
        category,
        condition,
        price,
        shipping,
      });
      onDone();
    } catch (e) {
      setProblem(plainError(e));
      setBusy(false);
    }
  }

  const gets =
    price !== null && shipping !== null ? homeSellerGets(price, shipping, rules.feeBps) : null;
  return (
    <View style={{ gap: 18 }}>
      <Field label="What it is" value={title} onChangeText={setTitle} maxLength={120} />
      <View style={{ gap: 6 }}>
        <Field
          label="What buyers should know"
          value={description}
          onChangeText={setDescription}
          maxLength={4000}
          multiline
          style={{ minHeight: 110, textAlignVertical: 'top' }}
        />
        <Body muted>
          Everyone can read this and see all its photos. Take out notes that are only for you.
        </Body>
      </View>
      <Group title="Kind of thing">
        {categories.map((c) => (
          <Pill
            key={c.slug}
            label={c.name}
            on={c.slug === category}
            onPress={() => {
              tapped();
              setCategory(c.slug);
            }}
          />
        ))}
      </Group>
      <ConditionField value={condition} onChange={setCondition} />
      <PriceField label="Your price" value={price} onChange={setPrice} min={rules.minPrice} />
      <View style={{ gap: 6 }}>
        <PriceField
          label="What shipping costs the buyer"
          value={shipping}
          onChange={setShipping}
          min={0}
          optional
        />
        <Body muted>
          To anywhere in Canada. Look up the price at Canada Post, or type 0 if you pay it.
        </Body>
      </View>
      {gets !== null && price !== null && shipping !== null && (
        <View style={styles.sum}>
          <Text style={styles.sumText}>
            {`The buyer pays ${formatCents(price + shipping)}. You get ${formatCents(gets)}, after our fee of ${formatCents(price + shipping - gets)}.`}
          </Text>
        </View>
      )}
      <Body muted>
        {`When it sells, you pack it and send it within ${rules.shipDays} days. You are paid once it has arrived. If you do not send it, or it is not as you say here, the buyer gets their money back.`}
      </Body>
      {problem && <Outcome text={problem} />}
      <Button
        label={item.home_listing ? 'Save' : 'Put it in the shop'}
        busy={busy}
        onPress={() => void save()}
      />
    </View>
  );
}

/** A sale in our shop, for its seller: where it goes, and what is next. */
export function HomeSaleCard({
  sale,
  busy,
  run,
}: {
  sale: HomeSale;
  busy: boolean;
  run: (action: () => Promise<void>, done: string) => void;
}) {
  const styles = useStyles();
  const state = homeSaleState(sale);
  const words = homeSaleWords(sale);
  const [carrier, setCarrier] = useState(sale.carrier ?? '');
  const [tracking, setTracking] = useState(sale.tracking ?? '');
  const [copied, setCopied] = useState(false);
  const [calling, setCalling] = useState(false);
  const [reason, setReason] = useState('');
  const going = state === 'to_send' || (state === 'problem' && !sale.shipped_at);
  const open = going || state === 'sent' || state === 'problem';
  const address = sale.ship_to ? addressLines(sale.ship_to).join('\n') : '';
  return (
    <View style={{ gap: 14 }}>
      <View style={{ gap: 4 }}>
        <Text accessibilityRole="header" style={styles.title}>
          {words.title}
        </Text>
        <Body>{words.next}</Body>
      </View>
      {state === 'problem' && sale.problem && (
        <View style={styles.box}>
          <Body muted>The buyer wrote</Body>
          <Body>{sale.problem}</Body>
        </View>
      )}
      {open && address !== '' && (
        <View style={styles.box}>
          <Body muted>Send it to</Body>
          <Text selectable style={styles.address}>
            {address}
          </Text>
          <Button
            label={copied ? 'Copied the address' : 'Copy the address'}
            icon={copied ? 'check' : undefined}
            variant="secondary"
            onPress={() => {
              tapped();
              void Clipboard.setStringAsync(address).then(() => setCopied(true));
            }}
          />
        </View>
      )}
      {(going || state === 'sent') && !calling && (
        <>
          <Field
            label="Who carries it"
            placeholder="Canada Post"
            value={carrier}
            onChangeText={setCarrier}
            maxLength={60}
          />
          <Field
            label="Tracking number, if there is one"
            value={tracking}
            onChangeText={setTracking}
            maxLength={100}
            autoCapitalize="characters"
            autoCorrect={false}
          />
          <Button
            label={going ? 'I sent it' : 'Save the tracking number'}
            variant={going ? 'primary' : 'secondary'}
            busy={busy}
            onPress={() =>
              run(
                () => sendOwnThing(supabase, sale.order_id, { carrier, tracking }),
                going ? 'Noted. We told the buyer that it is on its way.' : 'Saved.',
              )
            }
          />
        </>
      )}
      {(going || state === 'problem') &&
        (calling ? (
          <>
            <Field
              label="Why? The buyer reads this."
              value={reason}
              onChangeText={setReason}
              maxLength={300}
            />
            <Body>
              {`The buyer gets all of ${formatCents(sale.price_cents + sale.shipping_cents)} back. This cannot be undone.`}
            </Body>
            <Button
              label="Give the money back"
              busy={busy}
              disabled={!reason.trim()}
              onPress={() =>
                run(
                  () => cancelOwnThingSale(supabase, sale.order_id, reason),
                  'Cancelled. The buyer is getting their money back.',
                )
              }
            />
            <Button label="Do not cancel" variant="secondary" onPress={() => setCalling(false)} />
          </>
        ) : (
          <Button
            label={going ? 'I cannot send it' : 'Give the buyer their money back'}
            variant="secondary"
            disabled={busy}
            onPress={() => setCalling(true)}
          />
        ))}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  title: { fontFamily: type.heading, fontSize: 20, lineHeight: 26, color: colors.ink },
  box: {
    gap: 8,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.white,
  },
  address: { fontFamily: type.body, fontSize: 16, lineHeight: 23, color: colors.ink },
  sum: { padding: 14, borderRadius: radii.md, backgroundColor: colors.greenTint },
  sumText: { fontFamily: type.semibold, fontSize: 16, lineHeight: 23, color: colors.greenDark },
}));
