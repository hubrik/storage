// Where a thing is in their own places, with moving it. Its label is a line further down the page.
import {
  listOwnPlaces,
  listPlacesForThing,
  moveOwnThing,
  pickupOwnThing,
  type MyItem,
  type PlaceForThing,
} from '@storage/api';
import { placeLine, type OwnPlace } from '@storage/core';

import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Text, View } from 'react-native';
import { LinkRow } from '@/components/link-row';
import { CardButton, PlaceCard } from '@/components/place-card';
import { PlacesForThing } from '@/components/place-choices';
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
  onResult,
}: {
  item: MyItem;
  name: string;
  canManage: boolean;
  /** Also someone else's, in a place they manage. */
  canMove: boolean;
  /** Saves what was typed. */
  beforeLeaving: () => Promise<void>;
  onChanged: () => Promise<void>;
  /** There is something to read in this part of the page now. */
  onResult: (part: ComponentRef<typeof View>) => void;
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
  const [open, setOpen] = useState<'move'>();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; ok?: boolean }>();
  const part = useRef<ComponentRef<typeof View>>(null);
  const say = useRef(onResult);
  useEffect(() => {
    say.current = onResult;
  });
  // Once it is on the screen: the list of places that was open is gone by then.
  useEffect(() => {
    if (result && part.current) say.current(part.current);
  }, [result]);
  const at = item.location;
  // Until they are here, as if it is one of them: the page must not move under a finger.
  const isAt = places?.find((p) => p.id === at?.id);
  const opens = !places || !!isAt;

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true);
    setResult(undefined);
    try {
      await beforeLeaving();
      await action();
      setOpen(undefined);
      await onChanged();
      setResult({ text: done, ok: true });
    } catch (e) {
      setResult({ text: plainError(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <View ref={part} style={{ gap: 10 }}>
      <PlaceCard
        title={at?.name ?? 'Not put away yet'}
        detail={at && opens ? placeLine(places ?? [], isAt?.parent_id ?? null) : undefined}
        // The team's, in a private place of someone: its name says where, and there is no more to see.
        onPress={
          at && opens
            ? () => router.push({ pathname: '/places/[id]', params: { id: at.id } })
            : undefined
        }
        side={
          at && canMove && !open ? (
            <CardButton label="Move" says="Move it" onPress={() => setOpen('move')} />
          ) : undefined
        }
      >
        {!at && canMove && !open && (
          <CardButton label="Choose a place" primary onPress={() => setOpen('move')} />
        )}
      </PlaceCard>
      {result && <Outcome text={result.text} ok={result.ok} />}
      {item.to_storage_at && !open && (
        <>
          {!result && <Body muted>It is on your pickup list, to go to our storage.</Body>}
          <BookPickup />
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
          <PlacesForThing
            places={goesIn}
            thing={{ location_id: at?.id ?? null, oversized: item.size_category === 'oversized' }}
            busy={busy}
            onPick={(to) =>
              void run(() => moveOwnThing(supabase, item.id, to.id), `It is in ${to.name} now.`)
            }
          />
          <Button label="Cancel" variant="secondary" onPress={() => setOpen(undefined)} />
        </>
      )}
    </View>
  );
}

/** Its own label, for what is in no bin: a page of its own puts it on. */
export function LabelLine({ item, name }: { item: MyItem; name: string }) {
  const at = item.location;
  if (!at || at.kind === 'bin' || at.kind === 'spot') return null;
  return (
    <LinkRow
      flat
      icon="qr"
      label={item.label_id ? 'Give it another label' : 'Put a label on it'}
      detail={item.label_id ? 'In place of the one it has' : 'For large things'}
      onPress={() =>
        router.push({
          pathname: '/places/scan',
          params: { kind: 'item', target: item.id, name },
        })
      }
    />
  );
}

const useStyles = themedStyles((colors) => ({
  section: { marginTop: 22, fontFamily: type.semibold, fontSize: 18, color: colors.ink },
}));
