// Where a thing is in their own places, with moving it, its label, and taking it off the list.
import {
  listOwnPlaces,
  listPlacesForThing,
  moveOwnThing,
  pickupOwnThing,
  removeOwnThing,
  type MyItem,
  type PlaceForThing,
} from '@storage/api';
import { choicesForThing, placeLine, thingNeedsLabel, type OwnPlace } from '@storage/core';

import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { goBack } from '@/components/back-screen';
import { Confirm } from '@/components/confirm';
import { LinkRow } from '@/components/link-row';
import { PlaceChoices } from '@/components/place-choices';
import { BookPickup, ToStorage } from '@/components/to-storage';
import { Body, Button, Outcome } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { themedStyles } from '@/lib/theme';

export function OwnThing({
  item,
  name,
  canManage,
  canMove,
  beforeLeaving,
  onChanged,
}: {
  item: MyItem;
  name: string;
  canManage: boolean;
  /** Also someone else's, in a place they manage. */
  canMove: boolean;
  /** Saves what was typed. */
  beforeLeaving: () => Promise<void>;
  onChanged: () => Promise<void>;
}) {
  const styles = useStyles();
  const holder = item.location?.owner_id;
  // Where it is, and where it can go: that can be in the places of someone else too.
  const [places, setPlaces] = useState<OwnPlace[]>();
  const [goesIn, setGoesIn] = useState<PlaceForThing[]>([]);
  useFocusEffect(
    useCallback(() => {
      let gone = false;
      Promise.all([
        holder ? listOwnPlaces(supabase, holder) : [],
        listPlacesForThing(supabase, item.id),
      ])
        .then(([around, all]) => {
          if (gone) return;
          setPlaces(around);
          setGoesIn(all);
        })
        // Without a connection its place still shows, by its name.
        .catch(() => undefined);
      return () => {
        gone = true;
      };
      // Afresh when it changes hands: other places fit then.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [holder, item.id, item.owner_id, item.shared]),
  );
  const [open, setOpen] = useState<'move' | 'remove'>();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; ok?: boolean }>();
  const at = item.location;
  const holders = [...new Set(goesIn.map((p) => p.owner_id))];
  // Until they are here, as if it is one of them: the page must not move under a finger.
  const isAt = places?.find((p) => p.id === at?.id);
  const opens = !places || !!isAt;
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
      {!at && <Body muted>In no place yet.</Body>}
      {/* The team's, in a private place of someone: its name says where, and there is no more to see. */}
      {at && !opens && <Body>{at.name}</Body>}
      {at && opens && (
        <LinkRow
          icon="home"
          label={at.name}
          detail={placeLine(places ?? [], isAt?.parent_id ?? null)}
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
      {canMove && !open && (
        <>
          {canManage && thingNeedsLabel(item) && (
            <Body muted>It is in no bin, so it needs a label of its own to be found by.</Body>
          )}
          {canManage && !inBin && at && (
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
          {canManage && (
            <Button
              label="Take it off the list"
              variant="secondary"
              onPress={() => setOpen('remove')}
            />
          )}
        </>
      )}
      {open === 'move' && (
        <>
          <Text style={styles.section}>Where does it go?</Text>
          {canManage && (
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
          )}
          {holders.length === 0 && <PlaceChoices choices={[]} onPick={() => undefined} />}
          {holders.map((h) => {
            const theirs = goesIn.filter((p) => p.owner_id === h);
            const whose = [...new Set(theirs.map((p) => p.whose ?? 'My places'))].join(', ');
            return (
              <View key={h} style={{ gap: 8 }}>
                {holders.length > 1 && <Body muted>{whose}</Body>}
                <PlaceChoices
                  choices={choicesForThing(theirs, {
                    location_id: at?.id ?? null,
                    oversized: item.size_category === 'oversized',
                  })}
                  onPick={(to) =>
                    void run(
                      () => moveOwnThing(supabase, item.id, to.id),
                      `It is in ${to.name} now.`,
                    )
                  }
                />
              </View>
            );
          })}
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
