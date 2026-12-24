// Where do these go? Scan the label of a bin or floor spot, or pick the place by name.
// A blank label can be put on a place that has none, right here, so the photos are not lost.
import {
  bindLabel,
  listLabelPlaces,
  listPlaceThings,
  type LabelPlace,
  type LabelLookup,
  type PlaceThings,
} from '@storage/api';
import type { ContainerKind } from '@storage/core';
import { colors, radii, touch } from '@storage/ui';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { checkLabel } from '@/lib/check-label';
import { useFeedback } from '@/lib/feedback';
import { plainError, refusal } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { Body, Button, ErrorText, Field, Heading } from './primitives';
import { Scanner } from './scanner';

export type ChosenPlace = {
  code: string;
  kind: ContainerKind;
  name: string;
  /** Whose things are in it. Nobody's when it is empty. */
  owner: PlaceThings['owner'];
};
type Holder = LabelPlace & { kind: ContainerKind };

export const placeName = (place: { kind: ContainerKind; name: string }) =>
  `${place.kind === 'bin' ? 'bin' : 'spot'} ${place.name}`;

const title = (place: { kind: ContainerKind; name: string }) =>
  `${place.kind === 'bin' ? 'Bin' : 'Spot'} ${place.name}`;

/** Why things cannot go into what was scanned. Null when they can, or when the label is blank. */
function notHere(label: LabelLookup | null): string | null {
  if (!label) return 'No signal. Try again in a moment. Your photos are still here.';
  if (!label.found) return 'Not a STOR.IST label.';
  if (label.retired) return 'This label was replaced. Scan the new one.';
  if (!label.bound) return null;
  if (label.target_type === 'shelf') return 'That is a shelf. Scan the bin that is on it.';
  if (label.target_type !== 'bin' && label.target_type !== 'spot')
    return 'Scan the label of a bin or a floor spot.';
  return null;
}

export function PlacePicker({ onPlace }: { onPlace: (place: ChosenPlace) => void }) {
  const [byName, setByName] = useState(false);
  /** A scanned label that is not on anything yet. */
  const [blank, setBlank] = useState<string>();
  /** A place picked by name that has no label yet. */
  const [bare, setBare] = useState<Holder>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const feedback = useFeedback();

  async function choose(id: string, place: Omit<ChosenPlace, 'owner'>) {
    setBusy(true);
    setError(undefined);
    try {
      const { owner } = await listPlaceThings(supabase, id);
      feedback.ok();
      onPlace({ ...place, owner });
    } catch (e) {
      feedback.error();
      setError(plainError(e, 'No signal. Try again in a moment. Your photos are still here.'));
      setBusy(false);
    }
  }

  function startAgain() {
    setError(undefined);
    setBlank(undefined);
    setBare(undefined);
    setByName(false);
  }

  /** Put a blank label on a place that has none, and go on with that place. */
  async function attach(code: string, place: Holder) {
    setBusy(true);
    setError(undefined);
    try {
      await bindLabel(supabase, code, place.kind, place.id);
    } catch (e) {
      feedback.error();
      setError(refusal(e));
      setBusy(false);
      return;
    }
    // From here on it is an ordinary label, also when the next step has no signal.
    startAgain();
    await choose(place.id, { code, kind: place.kind, name: place.name });
  }

  function refuse(why: string) {
    feedback.error();
    setError(why);
    setBusy(false);
  }

  async function onScan(code: string) {
    setBusy(true);
    setError(undefined);
    const label = await checkLabel(code, 6000);
    const no = notHere(label);
    if (no) return refuse(no);
    if (label && !label.bound) {
      if (bare) return attach(code, bare);
      feedback.ok();
      setBlank(code);
      setBusy(false);
      return;
    }
    if (bare) return refuse('That label is on something already. Scan a blank one.');
    if (!label?.target_id) return refuse('Scan the label of a bin or a floor spot.');
    await choose(label.target_id, {
      code,
      kind: label.target_type === 'spot' ? 'spot' : 'bin',
      name: label.location_name ?? code,
    });
  }

  function pick(place: Holder) {
    if (place.code) return void choose(place.id, { ...place, code: place.code });
    if (blank) return void attach(blank, place);
    setError(undefined);
    setBare(place);
  }

  const problem = error && <ErrorText>{error}</ErrorText>;

  if (blank)
    return (
      <>
        <Heading>That label is blank</Heading>
        <Body>{`Stick label ${blank} on a bin or floor spot, then tap which one it is.`}</Body>
        {problem}
        <PlaceList key="blank" unlabelled busy={busy} onPick={pick} />
        <Button label="Scan another label" variant="secondary" onPress={startAgain} />
      </>
    );

  if (bare)
    return (
      <>
        <Heading>{`${title(bare)} has no label`}</Heading>
        <Body>Stick a blank label on it, then scan the label.</Body>
        {problem}
        <Scanner prompt="Scan the blank label" onScan={(c) => void onScan(c)} paused={busy} />
        <Button label="Another place" variant="secondary" onPress={startAgain} />
      </>
    );

  return (
    <>
      <Heading>Where do they go?</Heading>
      {problem}
      {byName ? (
        <PlaceList busy={busy} onPick={pick} />
      ) : (
        <Scanner prompt="Scan a bin or spot" onScan={(c) => void onScan(c)} paused={busy} />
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

function PlaceList({
  busy,
  unlabelled,
  onPick,
}: {
  busy: boolean;
  /** Only the places that still need a label. */
  unlabelled?: boolean;
  onPick: (place: Holder) => void;
}) {
  const [places, setPlaces] = useState<Holder[]>();
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const [search, setSearch] = useState('');

  useEffect(() => {
    let current = true;
    listLabelPlaces(supabase).then(
      (all) => {
        if (!current) return;
        setPlaces(
          all.flatMap((p) =>
            p.kind === 'shelf' || (unlabelled && p.code) ? [] : [{ ...p, kind: p.kind }],
          ),
        );
        setFailed(false);
      },
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [round, unlabelled]);

  const wanted = search.trim().toLowerCase();
  const shown = (places ?? []).filter((p) =>
    `${p.name} ${p.within} ${p.code ?? ''}`.toLowerCase().includes(wanted),
  );
  return (
    <>
      <Field
        label="Find a bin or spot"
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
          {places.length > 0
            ? 'Nothing matches.'
            : unlabelled
              ? 'Every bin and spot has a label. Add a new bin in the back office, under Locations, then tap Look again.'
              : 'No bins or spots yet. Add one in the back office, under Locations, then tap Look again.'}
        </Body>
      )}
      {places?.length === 0 && <Button label="Look again" onPress={() => setRound((r) => r + 1)} />}
      {shown.map((p) => (
        <Pressable
          key={p.id}
          accessibilityRole="button"
          disabled={busy}
          onPress={() => onPick(p)}
          style={({ pressed }) => [styles.row, (pressed || busy) && { opacity: 0.6 }]}
        >
          <Text style={styles.name}>{title(p)}</Text>
          {p.within !== '' && <Text style={styles.within}>{p.within}</Text>}
          {!p.code && <Text style={styles.bare}>No label yet</Text>}
        </Pressable>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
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
  bare: { fontSize: 15, color: colors.danger },
});
