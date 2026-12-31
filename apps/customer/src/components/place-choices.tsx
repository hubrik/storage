// Pick one of the places, shown as they are inside each other, or scan the label of one.
import { lookupLabel, type PlaceForThing } from '@storage/api';
import {
  choicesForThing,
  findPlaces,
  PLACE_KIND,
  placeRows,
  type OwnPlace,
  type PlaceChoice,
} from '@storage/core';

import { useState } from 'react';
import { Text, View } from 'react-native';
import { LinkRow } from '@/components/link-row';
import { Body, Button, Outcome } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { SearchField } from '@/components/search-field';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { themedStyles } from '@/lib/theme';

type OnPick = (place: OwnPlace) => void;

/** The places that can be picked, each under what it is in, from A to Z, with a box to search them. */
export function PlaceChoices({ choices, onPick }: { choices: PlaceChoice[]; onPick: OnPick }) {
  return <GroupedChoices groups={[{ id: null, choices }]} onPick={onPick} />;
}

function GroupedChoices({
  groups,
  onPick,
}: {
  /** One for each person or team they are of, with whose they are when there are more. */
  groups: { id: string | null; whose?: string; choices: PlaceChoice[] }[];
  onPick: OnPick;
}) {
  const styles = useStyles();
  const [search, setSearch] = useState('');
  const can = groups.flatMap((g) => g.choices.filter((c) => c.allowed));
  if (can.length === 0)
    return <Body muted>There is no other place it can go yet. Add one first.</Body>;
  const shown = groups.flatMap(({ id, whose, choices }) => {
    const places = choices.map((c) => c.place);
    const all = placeRows(
      places,
      choices.filter((c) => c.allowed).map((c) => c.place),
    ).map((row) => ({ ...row, whose }));
    const { rows } = findPlaces(search, all);
    return rows.length > 0 ? [{ id, whose, places, rows }] : [];
  });
  return (
    <View style={{ gap: 8 }}>
      {can.length > 1 && <SearchField label="Find a place" value={search} onChange={setSearch} />}
      {shown.length === 0 && <Body muted>No place found.</Body>}
      {shown.map(({ id, whose, places, rows }) => (
        <View key={id} style={{ gap: 8 }}>
          {!!whose && <Body muted>{whose}</Body>}
          {rows.map(({ id: placeId, name, depth, allowed }) => {
            const place = places.find((p) => p.id === placeId);
            return place && allowed ? (
              <LinkRow
                key={placeId}
                label={name}
                detail={PLACE_KIND[place.kind]}
                indent={depth}
                onPress={() => onPick(place)}
              />
            ) : (
              <Text key={placeId} style={[styles.above, { marginLeft: depth * 18 }]}>
                {name}
              </Text>
            );
          })}
        </View>
      ))}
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
      <GroupedChoices
        groups={holders.map((h) => ({ ...h, whose: holders.length > 1 ? h.whose : undefined }))}
        onPick={onPick}
      />
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  above: { paddingVertical: 4, fontFamily: type.semibold, fontSize: 15, color: colors.muted },
}));
