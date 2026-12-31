// Pick one of the places, shown as they are inside each other, or scan the label of one.
import { lookupLabel, type PlaceForThing } from '@storage/api';
import { choicesForThing, PLACE_KIND, type OwnPlace, type PlaceChoice } from '@storage/core';

import { useState } from 'react';
import { Text, View } from 'react-native';
import { LinkRow } from '@/components/link-row';
import { Body, Button, Outcome } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { themedStyles } from '@/lib/theme';

export function PlaceChoices({
  choices,
  onPick,
}: {
  choices: PlaceChoice[];
  onPick: (place: OwnPlace) => void;
}) {
  const styles = useStyles();
  if (!choices.some((c) => c.allowed))
    return <Body muted>There is no other place it can go yet. Add one first.</Body>;
  return (
    <View style={{ gap: 8 }}>
      {choices.map(({ place, depth, allowed }) =>
        allowed ? (
          <LinkRow
            key={place.id}
            label={place.name}
            detail={PLACE_KIND[place.kind]}
            indent={depth}
            onPress={() => onPick(place)}
          />
        ) : (
          <Text key={place.id} style={[styles.above, { marginLeft: depth * 18 }]}>
            {place.name}
          </Text>
        ),
      )}
    </View>
  );
}

/**
 * Where things at home can go: scan the label of a place, or pick one. They are under whose places
 * those are, when they are not all of one.
 */
export function PlacesForThing({
  places,
  thing,
  busy,
  onPick,
}: {
  places: PlaceForThing[];
  thing: { location_id: string | null; oversized: boolean };
  /** On its way already. */
  busy: boolean;
  onPick: (place: OwnPlace) => void;
}) {
  const [scanning, setScanning] = useState(false);
  const [looking, setLooking] = useState(false);
  const [problem, setProblem] = useState<string>();
  const holders = [...new Set(places.map((p) => p.owner_id))].map((id) => {
    const theirs = places.filter((p) => p.owner_id === id);
    return {
      id,
      whose: [...new Set(theirs.map((p) => p.whose ?? 'My places'))].join(', '),
      choices: choicesForThing(theirs, thing),
    };
  });
  const allowed = holders.flatMap((h) => h.choices.filter((c) => c.allowed).map((c) => c.place));

  async function scanned(code: string) {
    setProblem(undefined);
    setLooking(true);
    try {
      const found = await lookupLabel(supabase, code);
      const to = allowed.find((p) => p.id === found.target_id);
      if (to) return onPick(to);
      const other = places.find((p) => p.id === found.target_id);
      setProblem(
        !found.found
          ? 'We do not know that label.'
          : other && other.id === thing.location_id
            ? `That is ${other.name}, where it is now.`
            : other
              ? `That is ${other.name}. This is marked as too big for a bin.`
              : found.item_id
                ? 'That label is on a thing. Scan the one on a bin, locker or other place.'
                : found.bound
                  ? 'It cannot go there.'
                  : 'That label is not on anything yet.',
      );
    } catch (e) {
      setProblem(plainError(e));
    } finally {
      setLooking(false);
    }
  }

  if (scanning)
    return (
      <View style={{ gap: 10 }}>
        <Scanner
          prompt="Scan the label of the place"
          busy={busy || looking}
          onScan={(code) => void scanned(code)}
        />
        {problem && <Outcome text={problem} />}
        <Button
          label="Pick from the list instead"
          variant="secondary"
          onPress={() => {
            setProblem(undefined);
            setScanning(false);
          }}
        />
      </View>
    );
  if (allowed.length === 0) return <PlaceChoices choices={[]} onPick={onPick} />;
  return (
    <View style={{ gap: 8 }}>
      <LinkRow
        icon="scan"
        label="Scan a label"
        detail="On the bin, locker or place it goes to"
        onPress={() => setScanning(true)}
      />
      {holders.map((h) => (
        <View key={h.id} style={{ gap: 8 }}>
          {holders.length > 1 && <Body muted>{h.whose}</Body>}
          <PlaceChoices choices={h.choices} onPick={onPick} />
        </View>
      ))}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  above: { paddingVertical: 4, fontFamily: type.semibold, fontSize: 15, color: colors.muted },
}));
