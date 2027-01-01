// Where loose things go: scan a label, pick a place, or make a new one and put them straight in it.
import { itemName, lookupLabel, moveOwnThings, type MyItem } from '@storage/api';
import {
  canAddRoom,
  choicesForPuttingAway,
  count,
  newPlacesForPuttingAway,
  PLACE_KIND,
  type MapKind,
  type OwnPlace,
} from '@storage/core';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { AddPlace } from '@/components/add-place';
import { SectionTitle } from '@/components/back-screen';
import { LinkRow } from '@/components/link-row';
import { PlaceChoices } from '@/components/place-choices';
import { Body, Button, Outcome } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { labelError, type useOwnPlaces } from '@/lib/own-places';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';

export function PutAway({
  things,
  own,
  onCancel,
  onDone,
}: {
  things: MyItem[];
  own: ReturnType<typeof useOwnPlaces>;
  onCancel: () => void;
  onDone: (outcome: { text: string; ok: boolean }) => Promise<void>;
}) {
  const colors = useColors();
  const [open, setOpen] = useState<'scan' | { kind: MapKind; parent: OwnPlace }>();
  /** On their way there. */
  const [goal, setGoal] = useState<string>();
  const [problem, setProblem] = useState<string>();

  const oversized = things.some((t) => t.size_category === 'oversized');
  const choices = choicesForPuttingAway(own.listed, { oversized });
  const them = things.length === 1 ? 'it' : 'them';
  // Where the first of them is, or else the only place there is, something new can be added too.
  const homes = own.listed.filter((p) => p.kind === 'site');
  const at =
    own.listed.find((p) => things.some((t) => t.location?.id === p.id)) ??
    (homes.length === 1 ? homes[0] : undefined);
  const fresh =
    at && own.canPlaces && own.canChange(at)
      ? newPlacesForPuttingAway(own.listed, at, {
          oversized,
          area: !!own.plan && canAddRoom(own.plan),
        })
      : [];

  async function put(place: Pick<OwnPlace, 'id' | 'name'>) {
    setProblem(undefined);
    setGoal(place.name);
    const failed = await moveOwnThings(
      supabase,
      things.map((t) => t.id),
      place.id,
    );
    const what = things.length === 1 ? itemName(things[0]!) : count(things.length, 'thing');
    await onDone(
      failed.length === 0
        ? { text: `${what} ${things.length === 1 ? 'is' : 'are'} in ${place.name} now.`, ok: true }
        : {
            text:
              things.length === 1
                ? plainError(failed[0])
                : `${failed.length} of ${things.length} did not move. ${plainError(failed[0])}`,
            ok: false,
          },
    );
  }

  async function scanned(code: string) {
    setProblem(undefined);
    try {
      const found = await lookupLabel(supabase, code);
      const place = own.listed.find((p) => p.id === found.target_id);
      if (!place) return setProblem('That is not the label of one of these places.');
      if (place.kind === 'bin' && oversized)
        return setProblem('One of these is marked as too big for a bin.');
      await put(place);
    } catch (e) {
      setProblem(labelError(e));
    }
  }

  if (goal)
    return (
      <>
        <Body>
          Putting {them} in {goal}…
        </Body>
        <ActivityIndicator color={colors.green} />
      </>
    );
  const outcome = problem && <Outcome text={problem} />;
  if (open === 'scan')
    return (
      <>
        <Scanner prompt="Scan the label on it" onScan={(code) => void scanned(code)} />
        {outcome}
        <Button
          label="Pick from the list instead"
          variant="secondary"
          onPress={() => {
            setProblem(undefined);
            setOpen(undefined);
          }}
        />
      </>
    );
  if (open)
    return (
      <AddPlace
        key={open.kind}
        kind={open.kind}
        parent={open.parent}
        places={own.places}
        onCancel={() => setOpen(undefined)}
        // It was made for these, so they go straight in.
        onAdded={(id, name) => void put({ id, name })}
      />
    );
  return (
    <>
      {outcome}
      {choices.some((c) => c.allowed) ? (
        <>
          <LinkRow icon="scan" label="Scan a label" onPress={() => setOpen('scan')} />
          <PlaceChoices choices={choices} onPick={(p) => void put(p)} />
        </>
      ) : (
        <Body>
          {fresh.length > 0
            ? `Say where in ${at!.name}, such as an area or a bin. Or leave ${them} as ${things.length === 1 ? 'it is' : 'they are'}.`
            : 'There is no other place yet. Add one under My places.'}
        </Body>
      )}
      {fresh.length > 0 && (
        <>
          <SectionTitle>
            {choices.some((c) => c.allowed) ? 'Not in the list?' : 'Add one'}
          </SectionTitle>
          {fresh.map(({ kind, parent }) => (
            <LinkRow
              key={`${kind}-${parent.id}`}
              icon="plus"
              label={`A new ${PLACE_KIND[kind].toLowerCase()} in ${parent.name}`}
              onPress={() => {
                setProblem(undefined);
                setOpen({ kind, parent });
              }}
            />
          ))}
        </>
      )}
      <Button label="Cancel" variant="secondary" onPress={onCancel} />
    </>
  );
}
