// Change one thing on a pickup before the customer signs: its name, its bin, or whether it goes.
import {
  removePickupThing,
  renamePickupThing,
  setPickupThingMake,
  takeOutThing,
} from '@storage/api';
import { scannedBy } from '@storage/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Confirm } from '@/components/confirm';
import { Body, Button, ErrorText, Field, Heading } from '@/components/primitives';
import { useFeedback } from '@/lib/feedback';
import { plainError } from '@/lib/plain-error';
import { useQueue } from '@/lib/queue';
import { forgetScans, useStops } from '@/lib/stops';
import { supabase } from '@/lib/supabase';

export default function ChangeThing() {
  const { pickupId, itemId } = useLocalSearchParams<{ pickupId: string; itemId: string }>();
  const { stops, loading, reload } = useStops();
  const thing = stops.find((s) => s.id === pickupId)?.things.find((t) => t.id === itemId);
  const [name, setName] = useState<string>();
  const [brand, setBrand] = useState<string>();
  const [model, setModel] = useState<string>();
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const queue = useQueue();
  const feedback = useFeedback();

  const steps = queue.entries.filter((e) => scannedBy(e.op).includes(itemId));
  const sending = steps.some((e) => !e.failed);
  // Refused, and never on the booking: only this phone knows about it.
  const onlyHere = !stops.some((s) => s.pickup_items.some((p) => p.item.id === itemId));

  /** Changes the server, then shows what it has. Needs a signal, so nothing is half done. */
  async function run(change: () => Promise<void>, leave = false) {
    setBusy(true);
    setError(undefined);
    try {
      await change();
      await reload();
      feedback.done();
      if (leave) router.back();
    } catch (e) {
      feedback.error();
      setError(plainError(e));
    } finally {
      setBusy(false);
    }
  }

  const takeOut = () =>
    run(async () => {
      await takeOutThing(supabase, pickupId, itemId);
      await forgetScans([itemId]);
    });

  const remove = () =>
    run(async () => {
      if (!onlyHere) await removePickupThing(supabase, pickupId, itemId);
      for (const e of queue.now())
        if (e.op.kind === 'door_scan' || e.op.kind === 'photo')
          if (e.op.itemId === itemId) queue.discard(e.id);
      await forgetScans([itemId]);
    }, true);

  const typed = name?.trim() || thing?.title || '';
  const make = {
    brand: (brand ?? thing?.brand ?? '').trim(),
    model: (model ?? thing?.model ?? '').trim(),
  };
  const renamed = !!thing && typed !== thing.title;
  const remade =
    !!thing && (make.brand !== (thing.brand ?? '') || make.model !== (thing.model ?? ''));

  const save = () =>
    run(async () => {
      if (renamed) await renamePickupThing(supabase, pickupId, itemId, typed);
      if (remade) await setPickupThingMake(supabase, pickupId, itemId, make);
    });

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 14 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        {!thing ? (
          <Body muted>{loading ? 'Loading…' : 'This thing is not on the list.'}</Body>
        ) : (
          <>
            <Heading>{thing.title}</Heading>
            <Body>
              {thing.scanned
                ? thing.bin
                  ? `In bin ${thing.bin}.`
                  : `Has label ${thing.label ?? ''}.`
                : 'Not packed or labelled yet.'}
            </Body>
            {error && <ErrorText>{error}</ErrorText>}
            {sending ? (
              <Body>It is still being sent. You can change it once there is a signal.</Body>
            ) : removing ? (
              <Confirm
                question={`Take ${thing.title} off the list?`}
                detail="It stays with the customer, and goes from their things in the app."
                yes="Take it off the list"
                no="Keep it"
                busy={busy}
                onYes={() => void remove()}
                onNo={() => setRemoving(false)}
              />
            ) : (
              <>
                {!onlyHere && (
                  <>
                    <Field
                      label="Name"
                      value={name ?? thing.title}
                      onChangeText={setName}
                      maxLength={120}
                      returnKeyType="done"
                    />
                    <Field
                      label="Brand"
                      value={brand ?? thing.brand ?? ''}
                      onChangeText={setBrand}
                      maxLength={60}
                      returnKeyType="done"
                    />
                    <Field
                      label="Model"
                      value={model ?? thing.model ?? ''}
                      onChangeText={setModel}
                      maxLength={80}
                      returnKeyType="done"
                    />
                    {(renamed || remade) && (
                      <Button label="Save" busy={busy} onPress={() => void save()} />
                    )}
                    {thing.scanned ? (
                      <>
                        <Button
                          label={
                            thing.bin ? `Take it out of bin ${thing.bin}` : 'Take its label off'
                          }
                          variant="secondary"
                          busy={busy}
                          onPress={() => void takeOut()}
                        />
                        <Body muted>
                          {thing.bin
                            ? 'Then you can put it in another bin or give it its own label.'
                            : 'Throw the label away. Then you can put it in a bin or label it again.'}
                        </Body>
                      </>
                    ) : (
                      <>
                        <Button
                          label="Put it in a bin"
                          onPress={() =>
                            router.replace({
                              pathname: '/pickups/photo',
                              params: { pickupId, itemId },
                            })
                          }
                        />
                        <Button
                          label="Give it its own label"
                          variant="secondary"
                          onPress={() =>
                            router.replace({
                              pathname: '/pickups/label',
                              params: { pickupId, itemId, title: thing.title },
                            })
                          }
                        />
                      </>
                    )}
                  </>
                )}
                <Button
                  label="It is not going"
                  variant="secondary"
                  onPress={() => setRemoving(true)}
                />
              </>
            )}
          </>
        )}
        <Button label="Back" variant="secondary" onPress={() => router.back()} />
      </ScrollView>
    </SafeAreaView>
  );
}
