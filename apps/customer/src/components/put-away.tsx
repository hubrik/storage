// Where loose things go: scan the label of a bin, pick a bin or shelf, or start a new bin.
import { itemName, lookupLabel, moveOwnThings, type MyItem } from '@storage/api';
import { CAN_ADD, choicesForPuttingAway, count, isRoom, type OwnPlace } from '@storage/core';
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
  const [open, setOpen] = useState<'scan' | 'bin'>();
  /** On their way there. */
  const [goal, setGoal] = useState<string>();
  /** A bin that was made just now. */
  const [added, setAdded] = useState<{ id: string; name: string }>();
  const [problem, setProblem] = useState<string>();

  const oversized = things.some((t) => t.size_category === 'oversized');
  const choices = choicesForPuttingAway(own.listed, { oversized });
  const them = things.length === 1 ? 'it' : 'them';
  // Where the first of them is, a new bin can stand too.
  const at = own.listed.find((p) => things.some((t) => t.location?.id === p.id));
  const room =
    at && !oversized && own.canChange(at) && CAN_ADD[at.kind].includes('bin') ? at : undefined;
  const waits = added && own.toDo.labels.some((p) => p.id === added.id);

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
      if (!place || isRoom(place.kind))
        return setProblem('That is not the label of one of these bins or lockers.');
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
  if (open === 'bin' && room)
    return (
      <AddPlace
        kind="bin"
        parent={room}
        places={own.places}
        onCancel={() => setOpen(undefined)}
        onAdded={(id, name) => {
          setAdded({ id, name });
          setOpen(undefined);
          void own.reload();
        }}
      />
    );
  return (
    <>
      {outcome}
      {added &&
        (waits ? (
          <Outcome
            text={`${added.name} has no label yet, so nothing can go in. It is on your list.`}
          />
        ) : (
          <Outcome ok text={`${added.name} is added. Tap it to put ${them} in.`} />
        ))}
      {choices.some((c) => c.allowed) ? (
        <>
          <LinkRow
            icon="scan"
            label="Scan the label on a bin or locker"
            onPress={() => setOpen('scan')}
          />
          <PlaceChoices choices={choices} onPick={(p) => void put(p)} />
        </>
      ) : (
        <Body>
          {oversized
            ? 'There is no locker for something this big yet. It can stay where it is, with a label of its own.'
            : 'There is no locker, and no bin with a label, yet.'}
        </Body>
      )}
      {room && (
        <>
          <SectionTitle>Not in the list?</SectionTitle>
          <LinkRow icon="plus" label={`A new bin in ${room.name}`} onPress={() => setOpen('bin')} />
        </>
      )}
      <Button label="Cancel" variant="secondary" onPress={onCancel} />
    </>
  );
}
