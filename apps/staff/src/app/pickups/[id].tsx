// One stop: the customer's things, one tap each to label and scan, then sign-off.

import { pickupWhen, reopenPickup } from '@storage/api';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, ErrorText, Heading, Screen } from '@/components/primitives';
import { StopRow } from '@/components/stop-row';
import { SyncBanner } from '@/components/sync-banner';
import { plainError } from '@/lib/plain-error';
import { useStops } from '@/lib/stops';
import { supabase } from '@/lib/supabase';
import { Confirm } from '@/components/confirm';
import { useColors } from '@/lib/theme';

export default function StopScreen() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { stops, loading, reload } = useStops();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const stop = stops.find((s) => s.id === id);

  if (!stop) {
    return (
      <SafeAreaView style={{ flex: 1 }}>
        <Screen>
          <Body muted>{loading ? 'Loading…' : 'This pickup is not on your list.'}</Body>
          <Button label="Back" variant="secondary" onPress={() => router.back()} />
        </Screen>
      </SafeAreaView>
    );
  }

  const problems = stop.things.filter((t) => t.problem).length;
  const bins = new Map<string, number>();
  for (const t of stop.things) if (t.bin) bins.set(t.bin, (bins.get(t.bin) ?? 0) + 1);

  async function reopen(pickupId: string) {
    setBusy(true);
    setError(undefined);
    try {
      await reopenPickup(supabase, pickupId);
      await reload();
      setAsking(false);
    } catch (e) {
      setError(plainError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
        <Heading>{stop.customer?.full_name ?? 'Customer'}</Heading>
        <Body>{stop.window ? `Drop-off at our storage, ${pickupWhen(stop)}` : stop.address}</Body>
        {stop.notes && <Body muted>{stop.notes}</Body>}
        {stop.customer?.phone && (
          <Button
            label={`Call ${stop.customer.phone}`}
            variant="secondary"
            onPress={() => void Linking.openURL(`tel:${stop.customer?.phone}`)}
          />
        )}
        {!stop.signedOff && (
          <Button
            label={stop.scanned > 0 ? 'Photograph more things' : 'Photograph it all'}
            variant="go"
            onPress={() =>
              router.push({ pathname: '/pickups/photo', params: { pickupId: stop.id } })
            }
          />
        )}
        <SyncBanner />
        {stop.signOffProblem && (
          <ErrorText>{`The sign-off was not saved: ${stop.signOffProblem}. Check the list, then ask the customer again.`}</ErrorText>
        )}
        <Text style={{ fontSize: 15, fontWeight: '700', color: colors.muted, marginTop: 8 }}>
          {stop.scanned} OF {stop.things.length} SCANNED
        </Text>
        {bins.size > 0 && (
          <Body>{[...bins].map(([bin, n]) => `Bin ${bin}: ${n}`).join(' · ')}</Body>
        )}
        {stop.things.map((thing) => (
          <StopRow
            key={thing.id}
            thing={thing}
            locked={stop.signedOff}
            onPress={() => {
              if (thing.problem === 'bin') {
                router.push('/queue');
                return;
              }
              const listed = stop.pickup_items.some((p) => p.item.id === thing.id);
              router.push({
                pathname: '/pickups/label',
                params: {
                  pickupId: stop.id,
                  itemId: thing.id,
                  title: thing.title,
                  ...(listed ? {} : { isNew: '1', size: thing.size ?? undefined }),
                },
              });
            }}
            onChange={() =>
              router.push({
                pathname: '/pickups/thing',
                params: { pickupId: stop.id, itemId: thing.id },
              })
            }
          />
        ))}
        {!stop.signedOff && (
          <>
            <Button
              label="Add a thing not on the list"
              variant="secondary"
              onPress={() =>
                router.push({
                  pathname: '/pickups/label',
                  params: { pickupId: stop.id, isNew: '1' },
                })
              }
            />
            <Button
              label={
                problems > 0
                  ? `Fix ${problems} not saved first`
                  : stop.scanned > 0
                    ? `Customer sign-off: ${stop.scanned} things`
                    : 'Scan things first'
              }
              variant="go"
              onPress={() => {
                if (stop.scanned > 0 && problems === 0)
                  router.push({ pathname: '/pickups/sign-off', params: { pickupId: stop.id } });
              }}
            />
          </>
        )}
        {stop.signedOff && (
          <Body>
            Signed off{stop.signed_off_name ? ` by ${stop.signed_off_name}` : ''}. Take it all to
            storage.
          </Body>
        )}
        {error && <ErrorText>{error}</ErrorText>}
        {stop.status === 'collected' &&
          (asking ? (
            <Confirm
              question="Change the list?"
              detail="The sign-off stops counting. When you are done, the customer signs again for the new list."
              yes="Change the list"
              no="Leave it as signed"
              busy={busy}
              onYes={() => void reopen(stop.id)}
              onNo={() => setAsking(false)}
            />
          ) : (
            <Button label="Change the list" variant="secondary" onPress={() => setAsking(true)} />
          ))}
        <Button label="All pickups" variant="secondary" onPress={() => router.back()} />
      </ScrollView>
    </SafeAreaView>
  );
}
