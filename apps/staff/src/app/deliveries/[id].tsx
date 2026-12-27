// One delivery: scan each bin into the van, then hand the things over at the door.
import {
  ActionError,
  binNames,
  binTitle,
  cancelDelivery,
  completeDelivery,
  getDeliveryStops,
  loadDeliveryBin,
  type DeliveryStop,
} from '@storage/api';
import { dayName, formatCents } from '@storage/core';
import { radii } from '@storage/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Confirm } from '@/components/confirm';
import { Body, Button, Card, ErrorText, Field, Heading } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { useFeedback } from '@/lib/feedback';
import { today } from '@/lib/stops';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';

type Bin = DeliveryStop['bins'][number];
type Result = { ok: boolean; text: string };

const NO_SIGNAL = 'No signal. Try again in a moment.';
const reason = (e: unknown) => (e instanceof ActionError ? e.message : NO_SIGNAL);

/** "Locker B, B3": from the largest place to the smallest, without the site. */
const whereIs = (bin: Bin) =>
  bin.path
    .filter((p) => p.kind !== 'site')
    .map((p) => p.name)
    .reverse()
    .join(', ');

export default function DeliveryScreen() {
  const colors = useColors();
  const feedback = useFeedback();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [stop, setStop] = useState<DeliveryStop | null>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>();
  const [name, setName] = useState('');
  const [asking, setAsking] = useState(false);
  /** Done here: what to do with the bins now. */
  const [ended, setEnded] = useState<string>();

  const reload = useCallback(async () => {
    try {
      const stops = await getDeliveryStops(supabase, today());
      setStop(stops.find((s) => s.id === id) ?? null);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [id]);
  useEffect(() => {
    const t = setTimeout(() => void reload(), 0);
    return () => clearTimeout(t);
  }, [reload]);

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setResult(undefined);
    try {
      await action();
    } catch (e) {
      feedback.error();
      setResult({ ok: false, text: reason(e) });
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }

  const load = (code: string) =>
    act(async () => {
      const bin = await loadDeliveryBin(supabase, id, code);
      feedback.ok();
      setResult({ ok: true, text: `Bin ${bin} is in the van` });
      // It counts, also when the list cannot be read again right now.
      setStop(
        (now) =>
          now && {
            ...now,
            bins: now.bins.map((b) => (b.name === bin ? { ...b, loaded: true } : b)),
          },
      );
      await reload();
    });

  const handOver = (bins: Bin[]) =>
    act(async () => {
      if (!name.trim()) throw new ActionError('Type the name of whoever takes it in.');
      await completeDelivery(supabase, id, name.trim());
      feedback.done();
      setEnded(`Delivered. Take ${binNames(bins).replace(/^B/, 'b')} back empty.`);
    });

  const bringBack = (bins: Bin[]) =>
    act(async () => {
      await cancelDelivery(supabase, id);
      feedback.done();
      setEnded(
        bins.some((b) => b.loaded)
          ? `Cancelled. Put ${binNames(bins.filter((b) => b.loaded)).replace(/^B/, 'b')} back in place.`
          : 'Cancelled. Everything stays where it is.',
      );
    });

  const loaded = stop?.bins.every((b) => b.loaded) ?? false;
  const message = result && (
    <View
      accessibilityRole="alert"
      style={{
        padding: 20,
        borderRadius: radii.lg,
        backgroundColor: result.ok ? colors.green : colors.danger,
      }}
    >
      <Text style={{ fontSize: 22, fontWeight: '800', color: colors.white }}>{result.text}</Text>
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 16 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Heading>{stop?.customer_name ?? 'Delivery'}</Heading>
        {failed && (
          <>
            <ErrorText>{NO_SIGNAL}</ErrorText>
            <Button label="Try again" onPress={() => void reload()} />
          </>
        )}
        {stop === undefined && !failed && <ActivityIndicator color={colors.green} />}
        {stop === null && <Body>This delivery is cancelled, or it is not yours.</Body>}
        {stop && (
          <>
            <View style={{ gap: 4 }}>
              <Body>
                {stop.delivery_date === today() ? 'Today' : dayName(stop.delivery_date)} ·{' '}
                {stop.address}
              </Body>
              {stop.customer_phone && <Body muted>{stop.customer_phone}</Body>}
              {stop.notes && <Body>Note: {stop.notes}</Body>}
            </View>
            {ended ? (
              <View
                accessibilityRole="alert"
                style={{ padding: 20, borderRadius: radii.lg, backgroundColor: colors.green }}
              >
                <Text style={{ fontSize: 24, fontWeight: '800', color: colors.white }}>
                  {ended}
                </Text>
              </View>
            ) : stop.status === 'delivered' ? (
              <Body>Delivered to {stop.received_by}.</Body>
            ) : (
              <>
                {!loaded && (
                  <>
                    <Scanner
                      prompt="Scan a bin into the van"
                      paused={busy}
                      onScan={(code) => void load(code)}
                    />
                    {message}
                  </>
                )}
                {stop.bins.map((b) => (
                  <Card key={b.id}>
                    <Text
                      style={{
                        fontSize: 20,
                        fontWeight: '700',
                        color: b.loaded ? colors.green : colors.ink,
                      }}
                    >
                      {binTitle(b)}
                      {b.loaded ? ' · in the van' : ''}
                    </Text>
                    {!b.loaded && <Body>{whereIs(b)}</Body>}
                    <Body muted>{b.things.join(', ')}</Body>
                  </Card>
                ))}
                {loaded && (
                  <>
                    {!!stop.unpaid && (
                      <View
                        accessibilityRole="alert"
                        style={{
                          padding: 16,
                          borderRadius: radii.lg,
                          backgroundColor: colors.saleTint,
                        }}
                      >
                        <Text style={{ fontSize: 20, fontWeight: '700', color: colors.ink }}>
                          Owes {formatCents(stop.unpaid)} on past bills
                        </Text>
                        <Body>Check with an admin before you hand it over.</Body>
                      </View>
                    )}
                    <Body>
                      At the door: they take their things out, and you take the empty{' '}
                      {stop.bins.length === 1 ? 'bin' : 'bins'} back.
                    </Body>
                    <Field
                      label="Who takes it in?"
                      value={name}
                      onChangeText={setName}
                      maxLength={120}
                      autoComplete="off"
                    />
                    {message}
                    <Button
                      label="Handed over"
                      variant="go"
                      busy={busy}
                      onPress={() => void handOver(stop.bins)}
                    />
                  </>
                )}
                {asking ? (
                  <Confirm
                    question="Cancel this delivery?"
                    detail="Everything stays stored in its bin, and the customer pays nothing. They get a message."
                    yes="Yes, cancel it"
                    no="Not now"
                    busy={busy}
                    onYes={() => void bringBack(stop.bins)}
                    onNo={() => setAsking(false)}
                  />
                ) : (
                  <Button
                    label={loaded ? 'Nobody home, bring it back' : 'Cancel this delivery'}
                    variant="secondary"
                    onPress={() => setAsking(true)}
                  />
                )}
              </>
            )}
          </>
        )}
        <Button label="Back" variant="secondary" onPress={() => router.back()} />
      </ScrollView>
    </SafeAreaView>
  );
}
