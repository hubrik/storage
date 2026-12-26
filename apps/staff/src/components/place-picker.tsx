// Where do these go? Scan the label of a bin, shelf or floor spot, or pick the place by name.
import {
  listLabelPlaces,
  listPlaceThings,
  type LabelPlace,
  type LabelLookup,
  type PlaceThings,
} from '@storage/api';
import type { ContainerKind } from '@storage/core';
import { radii, touch } from '@storage/ui';
import { useEffect, useState } from 'react';
import { Pressable, Text } from 'react-native';
import { checkLabel } from '@/lib/check-label';
import { useFeedback } from '@/lib/feedback';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { Body, Button, ErrorText, Field, Heading } from './primitives';
import { Scanner } from './scanner';
import { themedStyles } from '@/lib/theme';

export type ChosenPlace = {
  code: string;
  kind: ContainerKind;
  name: string;
  /** Whose things are in it. Nobody's when it is empty, and customers share a shelf. */
  owner: PlaceThings['owner'];
};
type Holder = LabelPlace & { kind: ContainerKind; code: string };

export const placeName = (place: { kind: ContainerKind; name: string }) =>
  `${place.kind} ${place.name}`;

const WRONG_LABEL = 'Scan the label of a bin, a shelf or a floor spot.';

/** "Shelf A-1" */
export const placeTitle = (place: { kind: ContainerKind; name: string }) => {
  const words = placeName(place);
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** What a label is on, when things can go straight in or on it. */
export function holderKind(label: Pick<LabelLookup, 'target_type'>): ContainerKind | null {
  const kind = label.target_type;
  return kind === 'bin' || kind === 'shelf' || kind === 'spot' ? kind : null;
}

/** Why things cannot go straight onto what was scanned. Null when they can. */
function refusal(label: LabelLookup | null): string | null {
  if (!label) return 'No signal. Try again in a moment. Your photos are still here.';
  if (!label.found) return 'Not a STOR.IST label.';
  if (label.retired) return 'This label was replaced. Scan the new one.';
  if (!label.bound) return 'That label is blank. Put it on a bin first, with Label a bin or shelf.';
  if (!holderKind(label)) return WRONG_LABEL;
  return null;
}

export function PlacePicker({ onPlace }: { onPlace: (place: ChosenPlace) => void }) {
  const [byName, setByName] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const feedback = useFeedback();

  async function choose(id: string, place: Omit<ChosenPlace, 'owner'>) {
    setBusy(true);
    setError(undefined);
    try {
      const { owner } = await listPlaceThings(supabase, id, place.kind);
      feedback.ok();
      onPlace({ ...place, owner });
    } catch (e) {
      feedback.error();
      setError(plainError(e, 'No signal. Try again in a moment. Your photos are still here.'));
      setBusy(false);
    }
  }

  async function onScan(code: string) {
    setBusy(true);
    setError(undefined);
    const label = await checkLabel(code, 6000);
    const no = refusal(label);
    const kind = label && holderKind(label);
    if (no || !label?.target_id || !kind) {
      feedback.error();
      setError(no ?? WRONG_LABEL);
      setBusy(false);
      return;
    }
    await choose(label.target_id, {
      code,
      kind,
      name: label.location_name ?? code,
    });
  }

  return (
    <>
      <Heading>Where do they go?</Heading>
      {error && <ErrorText>{error}</ErrorText>}
      {byName ? (
        <PlaceList busy={busy} onPick={(p) => void choose(p.id, p)} />
      ) : (
        <Scanner prompt="Scan a bin, shelf or spot" onScan={(c) => void onScan(c)} paused={busy} />
      )}
      <Button
        label={byName ? 'Scan its label instead' : 'Pick from a list'}
        variant="secondary"
        onPress={() => {
          setError(undefined);
          setByName(!byName);
        }}
      />
    </>
  );
}

function PlaceList({ busy, onPick }: { busy: boolean; onPick: (place: Holder) => void }) {
  const styles = useStyles();
  const [places, setPlaces] = useState<Holder[]>();
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const [search, setSearch] = useState('');

  useEffect(() => {
    let current = true;
    listLabelPlaces(supabase).then(
      (all) => {
        if (!current) return;
        // Things are stored by label, so a place without one cannot take any yet.
        setPlaces(all.flatMap((p) => (p.code ? [p as Holder] : [])));
        setFailed(false);
      },
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [round]);

  const wanted = search.trim().toLowerCase();
  const shown = (places ?? []).filter((p) =>
    `${p.name} ${p.within} ${p.code}`.toLowerCase().includes(wanted),
  );
  return (
    <>
      <Field
        label="Find a bin, shelf or spot"
        value={search}
        onChangeText={setSearch}
        autoCorrect={false}
        returnKeyType="done"
      />
      {failed && (
        <>
          <ErrorText>Could not load the bins. Check the signal and try again.</ErrorText>
          <Button label="Try again" onPress={() => setRound((r) => r + 1)} />
        </>
      )}
      {!places && !failed && <Body muted>Loading…</Body>}
      {places && shown.length === 0 && (
        <Body muted>
          {places.length === 0 ? 'No bin, shelf or spot has a label yet.' : 'Nothing matches.'}
        </Body>
      )}
      {shown.map((p) => (
        <Pressable
          key={p.id}
          accessibilityRole="button"
          disabled={busy}
          onPress={() => onPick(p)}
          style={({ pressed }) => [styles.row, (pressed || busy) && { opacity: 0.6 }]}
        >
          <Text style={styles.name}>{placeTitle(p)}</Text>
          {p.within !== '' && <Text style={styles.within}>{p.within}</Text>}
        </Pressable>
      ))}
    </>
  );
}

const useStyles = themedStyles((colors) => ({
  row: {
    minHeight: touch.staff,
    justifyContent: 'center',
    padding: 14,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  name: { fontSize: 18, fontWeight: '700', color: colors.ink },
  within: { fontSize: 15, color: colors.muted },
}));
