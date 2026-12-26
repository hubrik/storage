// Where a thing is in their own places, with moving it, its label, and taking it off the list.
import { moveOwnThing, pickupOwnThing, removeOwnThing, type MyItem } from '@storage/api';
import { choicesForThing, placeLine, thingNeedsLabel } from '@storage/core';

import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { goBack } from '@/components/back-screen';
import { Confirm } from '@/components/confirm';
import { LinkRow } from '@/components/link-row';
import { PlaceChoices } from '@/components/place-choices';
import { BookPickup, ToStorage } from '@/components/to-storage';
import { Body, Button, Outcome } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { useOwnPlaces } from '@/lib/own-places';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { themedStyles } from '@/lib/theme';

export function OwnThing({
  item,
  name,
  canManage,
  beforeLeaving,
  onChanged,
}: {
  item: MyItem;
  name: string;
  canManage: boolean;
  /** Saves what was typed. */
  beforeLeaving: () => Promise<void>;
  onChanged: () => Promise<void>;
}) {
  const styles = useStyles();
  const { places, canThings } = useOwnPlaces(item.owner_id);
  const [open, setOpen] = useState<'move' | 'remove'>();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; ok?: boolean }>();
  const at = item.location;
  const canChange = canManage && canThings;
  const inBin = at?.kind === 'bin' || at?.kind === 'spot';

  async function run(action: () => Promise<void>, done?: string) {
    setBusy(true);
    setResult(undefined);
    try {
      await beforeLeaving();
      await action();
      setOpen(undefined);
      if (!done) return goBack();
      await onChanged();
      setResult({ text: done, ok: true });
    } catch (e) {
      setResult({ text: plainError(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 10 }}>
      <Text style={styles.section}>Where it is</Text>
      {at && (
        <LinkRow
          icon="home"
          label={at.name}
          detail={placeLine(places, places.find((p) => p.id === at.id)?.parent_id ?? null)}
          onPress={() => router.push({ pathname: '/places/[id]', params: { id: at.id } })}
        />
      )}
      {result && <Outcome text={result.text} ok={result.ok} />}
      {item.to_storage_at && !open && (
        <>
          {!result && <Body muted>It is on your pickup list, to go to our storage.</Body>}
          <BookPickup />
        </>
      )}
      {canChange && !open && (
        <>
          {thingNeedsLabel(item) && (
            <Body muted>It is in no bin, so it needs a label of its own to be found by.</Body>
          )}
          {!inBin && (
            <Button
              label={item.label_id ? 'Give it another label' : 'Put a label on it'}
              variant={item.label_id ? 'secondary' : 'primary'}
              onPress={() =>
                router.push({
                  pathname: '/places/scan',
                  params: { kind: 'item', target: item.id, name },
                })
              }
            />
          )}
          <Button label="Move it" variant="secondary" onPress={() => setOpen('move')} />
          <Button
            label="Take it off the list"
            variant="secondary"
            onPress={() => setOpen('remove')}
          />
        </>
      )}
      {open === 'move' && (
        <>
          <Text style={styles.section}>Where does it go?</Text>
          <ToStorage
            detail="Puts it on your pickup list."
            on={!!item.to_storage_at}
            busy={busy}
            onChange={(on) =>
              void run(
                () => pickupOwnThing(supabase, item.id, on),
                on ? 'It is on your pickup list.' : 'It is off your pickup list.',
              )
            }
          />
          <PlaceChoices
            choices={choicesForThing(places, {
              location_id: at?.id ?? null,
              oversized: item.size_category === 'oversized',
            })}
            onPick={(to) =>
              void run(() => moveOwnThing(supabase, item.id, to.id), `It is in ${to.name} now.`)
            }
          />
          <Button label="Cancel" variant="secondary" onPress={() => setOpen(undefined)} />
        </>
      )}
      {open === 'remove' && (
        <Confirm
          question={`Take ${name} off your list?`}
          detail="For something you gave away, sold or threw out."
          yes="Yes, take it off"
          no="Keep it"
          busy={busy}
          onYes={() => void run(() => removeOwnThing(supabase, item.id))}
          onNo={() => setOpen(undefined)}
        />
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  section: { marginTop: 22, fontFamily: type.semibold, fontSize: 18, color: colors.ink },
}));
