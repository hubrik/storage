// What an insurer asks about a thing: its serial number, when it was bought, and the receipts.
import {
  addReceipt,
  isPdf,
  MOST_RECEIPTS,
  receiptsText,
  receiptUrls,
  removeReceipt,
  type MyItem,
} from '@storage/api';
import { BOUGHT_EXAMPLE, BOUGHT_PROBLEM, boughtText, readBought } from '@storage/core';
import { touch } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Confirm } from '@/components/confirm';
import { DoneLine, FactInput, FactLine } from '@/components/fact-line';
import { Button } from '@/components/primitives';
import type { Part } from '@/components/thing-facts';
import { type } from '@/lib/fonts';
import type { useItemDetails } from '@/lib/item-details';
import { pickPhoto } from '@/lib/photos';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { themedStyles } from '@/lib/theme';

/** To read only. What is not known is left out. */
export function ForInsuranceToRead({ item }: { item: MyItem }) {
  const { insurance, receipts } = item;
  return (
    <>
      {insurance?.serial_number && (
        <FactLine label="Serial number" value={insurance.serial_number} />
      )}
      {insurance?.bought_on && <FactLine label="Bought" value={boughtText(insurance.bought_on)} />}
      {receipts.length > 0 && (
        <FactLine label="Receipts" value={receiptsText(receipts.length)} open>
          <Receipts item={item} />
        </FactLine>
      )}
    </>
  );
}

export function ForInsurance({
  item,
  details,
  open,
  onOpen,
  status,
  askSource,
  onChanged,
}: {
  item: MyItem;
  details: ReturnType<typeof useItemDetails>;
  open?: Part;
  onOpen: (part?: Part) => void;
  status: ReactNode;
  /** Asks where a picture comes from, over the whole screen. */
  askSource: (onPick: (source: 'camera' | 'library') => void) => void;
  onChanged: () => Promise<unknown>;
}) {
  const line = (part: Part) => ({
    open: open === part,
    onPress: () => onOpen(open === part ? undefined : part),
  });
  const done = <DoneLine status={status} onDone={() => onOpen()} />;
  return (
    <View>
      <FactLine
        label="Serial number"
        value={details.serialNumber.trim()}
        {...line('serial number')}
      >
        <FactInput
          label="Serial number"
          autoFocus
          autoCapitalize="characters"
          autoCorrect={false}
          value={details.serialNumber}
          onChangeText={(serialNumber) => details.change({ serialNumber })}
          maxLength={80}
          placeholder="Often on a sticker on the back"
        />
        {done}
      </FactLine>
      <FactLine
        label="Bought"
        value={details.bought && boughtText(details.bought)}
        {...line('bought')}
      >
        <Bought value={details.bought} onChange={(bought) => details.change({ bought })} />
        {done}
      </FactLine>
      <FactLine label="Receipts" value={receiptsText(item.receipts.length)} {...line('receipts')}>
        <Receipts item={item} askSource={askSource} onChanged={onChanged} />
        <DoneLine onDone={() => onOpen()} />
      </FactLine>
    </View>
  );
}

/** As it is typed. Only what can be read as a date is passed on. */
function Bought({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (bought: string | null) => void;
}) {
  const styles = useStyles();
  const [text, setText] = useState(value ? boughtText(value) : '');
  const unread = text.trim() !== '' && readBought(text) === null;
  return (
    <View style={{ gap: 6 }}>
      <FactInput
        label="When you bought it"
        autoFocus
        autoCorrect={false}
        value={text}
        onChangeText={(next) => {
          setText(next);
          const bought = readBought(next);
          if (bought || next.trim() === '') onChange(bought);
        }}
        maxLength={40}
        placeholder={BOUGHT_EXAMPLE}
      />
      {unread && (
        <Text accessibilityLiveRegion="polite" style={styles.hint}>
          {BOUGHT_PROBLEM}
        </Text>
      )}
    </View>
  );
}

/** Without `askSource` they can only be looked at. */
function Receipts({
  item,
  askSource,
  onChanged,
}: {
  item: MyItem;
  askSource?: (onPick: (source: 'camera' | 'library') => void) => void;
  onChanged?: () => Promise<unknown>;
}) {
  const styles = useStyles();
  const { receipts } = item;
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  /** The one they may want to remove. */
  const [removing, setRemoving] = useState<string>();
  const paths = receipts.map((r) => r.storage_path).join(' ');

  useEffect(() => {
    let here = true;
    receiptUrls(supabase, paths.split(' ').filter(Boolean))
      .then((next) => here && setUrls(next))
      .catch(() => here && setProblem('Could not open the receipts. Check your connection.'));
    return () => {
      here = false;
    };
  }, [paths]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setProblem(undefined);
    try {
      await action();
      // It worked: a slow refresh must not read as a failure.
      await onChanged?.().catch(() => undefined);
      setRemoving(undefined);
    } catch (e) {
      setProblem(plainError(e));
    } finally {
      setBusy(false);
    }
  }

  const add = (source: 'camera' | 'library') =>
    void run(async () => {
      const bytes = await pickPhoto(source);
      if (bytes)
        await addReceipt(supabase, item.id, { id: Crypto.randomUUID(), bytes, kind: 'jpg' });
    });

  return (
    <View style={{ gap: 12 }}>
      {receipts.map((r, i) => {
        const name = `Receipt ${i + 1}`;
        const url = urls[r.storage_path];
        return removing === r.id ? (
          <Confirm
            key={r.id}
            question={`Remove ${name.toLowerCase()}?`}
            detail="We do not keep a copy."
            yes="Yes, remove it"
            no="Keep it"
            busy={busy}
            onYes={() => void run(() => removeReceipt(supabase, r))}
            onNo={() => setRemoving(undefined)}
          />
        ) : (
          <View key={r.id} style={styles.receipt}>
            <Text style={styles.name}>
              {name}
              {isPdf(r.storage_path) ? ' (PDF)' : ''}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open ${name.toLowerCase()}`}
              accessibilityState={{ disabled: !url }}
              disabled={!url}
              onPress={() => url && void WebBrowser.openBrowserAsync(url)}
              style={({ pressed }) => [styles.small, pressed && { opacity: 0.7 }]}
            >
              <Text style={styles.smallText}>Open</Text>
            </Pressable>
            {askSource && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${name.toLowerCase()}`}
                accessibilityState={{ disabled: busy }}
                disabled={busy}
                onPress={() => setRemoving(r.id)}
                style={({ pressed }) => [styles.small, pressed && { opacity: 0.7 }]}
              >
                <Text style={styles.smallText}>Remove</Text>
              </Pressable>
            )}
          </View>
        );
      })}
      {askSource && receipts.length < MOST_RECEIPTS && (
        <>
          <Button
            label="Add a picture of a receipt"
            variant="secondary"
            busy={busy && !removing}
            disabled={busy}
            onPress={() => askSource(add)}
          />
          <Text style={styles.hint}>To add a PDF, open this thing on stor.ist.</Text>
        </>
      )}
      {problem && (
        <Text accessibilityRole="alert" style={styles.error}>
          {problem}
        </Text>
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  hint: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  error: { fontFamily: type.body, fontSize: 15, lineHeight: 22, color: colors.danger },
  receipt: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontFamily: type.body, fontSize: 16, color: colors.ink },
  small: {
    minHeight: touch.min,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  smallText: { fontFamily: type.semibold, fontSize: 15, color: colors.ink },
}));
