// Arriving pickups: scan a bin, shelf or floor spot, then each thing's label, then take its photo.
// A bin packed at the door goes on a shelf in one scan, with everything in it.
// Only this stores a thing. The photo is the one the customer and the shop see: door photos stay
// private, because they can show the inside of someone's home.

import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PhotoStep } from '@/components/photo-step';
import { holderKind } from '@/components/place-picker';
import { Body, Button, Heading, Screen } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { SyncBanner } from '@/components/sync-banner';
import { checkLabel } from '@/lib/check-label';
import { useFeedback } from '@/lib/feedback';
import { useQueue } from '@/lib/queue';
import { useColors } from '@/lib/theme';

type Arriving = { itemId: string; code: string; title: string; stored: boolean };

export default function Receive() {
  const colors = useColors();
  const [container, setContainer] = useState<{ code: string; name: string }>();
  const [count, setCount] = useState(0);
  const [last, setLast] = useState<string>();
  const [packed, setPacked] = useState<{ code: string; name: string; things: number }>();
  const [arriving, setArriving] = useState<Arriving>();
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState<string>();
  const [error, setError] = useState<string>();
  const queue = useQueue();
  const feedback = useFeedback();
  // The label just used is often still in front of the camera when the next step starts: leave it
  // alone until the camera has looked away for a few seconds, or it would be read as a wrong label
  // for that step, or ask for the same photo again.
  const finished = useRef<{ code: string; at: number } | null>(null);

  function stillInView(code: string) {
    if (finished.current?.code !== code || Date.now() - finished.current.at >= 5000) return false;
    finished.current.at = Date.now();
    return true;
  }

  function store(code: string, name: string) {
    if (!container) return;
    queue.add({ kind: 'receive', containerCode: container.code, itemCode: code });
    setCount((n) => n + 1);
    setLast(name);
  }

  async function onShelf(code: string) {
    if (!packed || stillInView(code)) return;
    setError(undefined);
    setChecking(true);
    const label = await checkLabel(code);
    setChecking(false);
    if (code === packed.code || (label && label.target_type !== 'shelf')) {
      feedback.error();
      setError('That is not a locker.');
      return;
    }
    queue.add({ kind: 'receive_bin', binCode: packed.code, shelfCode: code });
    feedback.done();
    setNote(
      `Bin ${packed.name} is on ${label?.location_name ?? code}, with ${packed.things} ${packed.things === 1 ? 'thing' : 'things'} in it.`,
    );
    setPacked(undefined);
    finished.current = { code, at: Date.now() };
  }

  function finish(code: string) {
    finished.current = { code, at: Date.now() };
    setArriving(undefined);
  }

  async function onThing(code: string) {
    if (!container || stillInView(code)) return;
    setError(undefined);
    setNote(undefined);
    if (code === container.code) {
      feedback.error();
      setError('That is where they go. Scan the thing.');
      return;
    }
    setChecking(true);
    const label = await checkLabel(code);
    setChecking(false);
    if (label === null) {
      // No signal: store it now. Its photo needs to know which thing this is, so it waits.
      store(code, code);
      finish(code);
      feedback.ok();
      setNote(`No signal, so ${code} is in without a photo. Scan it again later to add one.`);
      return;
    }
    if (label.retired || label.target_type !== 'item' || !label.item_id) {
      feedback.error();
      setError(label.found ? "That is not a thing's label." : 'Not a STOR.IST label.');
      return;
    }
    const stored = label.status === 'stored' || label.status === 'for_sale';
    if (!stored && label.status !== 'in_transit') {
      feedback.error();
      setError(`${label.title ?? code} is not arriving. Look up its label.`);
      return;
    }
    feedback.ok();
    setArriving({ itemId: label.item_id, code, title: label.title ?? code, stored });
  }

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{ flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Screen>
          <Heading>
            {packed
              ? `Bin ${packed.name}`
              : container
                ? `Into ${container.name}`
                : 'Receive a pickup'}
          </Heading>
          <SyncBanner />
          {packed ? (
            <>
              <Body>
                {packed.things} {packed.things === 1 ? 'thing' : 'things'} came in it from a pickup.
                Put the bin in a locker, then scan the locker.
              </Body>
              <Scanner
                prompt="Scan the locker"
                paused={checking}
                onScan={(code) => void onShelf(code)}
              />
              <Button
                label="Put other things in it first"
                variant="secondary"
                onPress={() => {
                  setContainer({ code: packed.code, name: packed.name });
                  setCount(0);
                  setLast(undefined);
                  setPacked(undefined);
                }}
              />
            </>
          ) : !container ? (
            <>
              {note && <Body>{note}</Body>}
              <Body>
                Scan the bin the things go into, or the locker or floor spot they stand in.
              </Body>
              <Scanner
                prompt="Scan a bin, locker or spot"
                paused={checking}
                onScan={async (code) => {
                  if (stillInView(code)) return;
                  setError(undefined);
                  setNote(undefined);
                  setChecking(true);
                  const label = await checkLabel(code);
                  setChecking(false);
                  if (label && !holderKind(label)) {
                    feedback.error();
                    setError('That is not a bin, locker or floor spot.');
                    return;
                  }
                  feedback.ok();
                  finished.current = { code, at: Date.now() };
                  if (label?.arriving) {
                    setPacked({
                      code,
                      name: label.location_name ?? code,
                      things: label.arriving,
                    });
                    return;
                  }
                  setContainer({ code, name: label?.location_name ?? code });
                  setCount(0);
                  setLast(undefined);
                }}
              />
            </>
          ) : arriving ? (
            <>
              <Text style={{ fontSize: 22, fontWeight: '700', color: colors.ink }}>
                {arriving.title}
              </Text>
              <Body>
                {arriving.stored ? 'Already stored. Add a photo of it. ' : ''}
                Photograph just the thing: this is the picture shoppers see if it goes up for sale.
              </Body>
              <PhotoStep
                label="Take photo"
                onPhoto={(photo) => {
                  if (!arriving.stored) store(arriving.code, arriving.title);
                  queue.add({
                    kind: 'photo',
                    itemId: arriving.itemId,
                    photoId: photo.id,
                    uri: photo.uri,
                  });
                  feedback.done();
                  setNote(`Photo saved for ${arriving.title}.`);
                  finish(arriving.code);
                }}
              />
              <Button
                label={arriving.stored ? 'Cancel' : 'Store it without a photo'}
                variant="secondary"
                onPress={() => {
                  if (!arriving.stored) store(arriving.code, arriving.title);
                  finish(arriving.code);
                }}
              />
            </>
          ) : (
            <>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 20, fontWeight: '700', color: colors.ink }}>
                  {count} scanned in
                </Text>
                {last && <Text style={{ fontSize: 17, color: colors.green }}>Last: {last}</Text>}
              </View>
              <Scanner
                prompt="Scan each thing's label"
                paused={checking}
                onScan={(code) => void onThing(code)}
              />
              {note && <Body>{note}</Body>}
              <Button
                label={`Done with ${container.name}`}
                variant="secondary"
                onPress={() => {
                  setContainer(undefined);
                  setNote(undefined);
                }}
              />
            </>
          )}
          {error && (
            <Text accessibilityRole="alert" style={{ fontSize: 17, color: colors.danger }}>
              {error}
            </Text>
          )}
          <Button label="Home" variant="secondary" onPress={() => router.back()} />
        </Screen>
      </ScrollView>
    </SafeAreaView>
  );
}
