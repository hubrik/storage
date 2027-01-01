// Add stuff, the second step: where the things on the list go. A place of their own, or our storage.
import { lookupLabel } from '@storage/api';
import {
  choicesForAdding,
  count,
  firstName,
  MAX_PICKUP_THINGS,
  notReady,
  tooMany,
  type OwnPlace,
} from '@storage/core';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { AddingNow } from '@/components/adding-now';
import { AddPlace } from '@/components/add-place';
import { SectionTitle } from '@/components/back-screen';
import { GetUnlimited } from '@/components/get-unlimited';
import { LinkRow } from '@/components/link-row';
import { PlaceChoices } from '@/components/place-choices';
import { Body, Button, Outcome } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { TeamsOrMine } from '@/components/teams-or-mine';
import { labelError, useOwnPlaces } from '@/lib/own-places';
import type { Snaps } from '@/lib/snaps';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';

type Goal = Pick<OwnPlace, 'id' | 'name' | 'kind' | 'shared'>;

const areIn = (things: number) => `${count(things, 'thing')} ${things === 1 ? 'is' : 'are'}`;

export function WhereTo({
  snaps,
  storage,
  onBack,
  onStorage,
  onPlaced,
}: {
  snaps: Snaps;
  /** What to say about our storage. Left out for someone who cannot send things there. */
  storage?: string;
  /** To the list. */
  onBack: () => void;
  onStorage: () => void;
  /** With what was put there: "2 things are". */
  onPlaced: (place: Goal, things: string) => void;
}) {
  const colors = useColors();
  const own = useOwnPlaces();
  const { rows, pending, fetching, problem, setProblem, save, leavePhotos } = snaps;
  const [goal, setGoal] = useState<Goal>();
  const [chosen, setTheirs] = useState<boolean>();
  // Into a bin of their own go things of their own, unless they say otherwise.
  const theirs = chosen ?? (!!goal && own.binOwners[goal.id]?.whose === null);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  /** How many there were when they were saved: each leaves the list once its photo is sent. */
  const [many, setMany] = useState(0);
  const { listed: places, canPlaces, canThings } = own;
  const them = rows.length === 1 ? 'it' : 'them';
  const full = tooMany(rows, own.plan);

  /** False when a name is missing. Back on the list they can type it. */
  function ready() {
    const wrong = notReady(rows, pending + (fetching ? 1 : 0));
    if (!wrong) return true;
    setProblem(wrong);
    if (rows.some((r) => !r.naming && !r.title.trim())) onBack();
    return false;
  }

  async function put(place: Goal) {
    setGoal(place);
    if (!ready()) return setGoal(undefined);
    setSaving(true);
    setMany(rows.length);
    const ok = await save(place.id, place.kind === 'bin', place.shared && theirs);
    setSaving(false);
    if (ok) onPlaced(place, areIn(rows.length));
  }

  /** In a shared space there is one more question first. */
  function pick(place: Goal) {
    setProblem(undefined);
    setScanning(false);
    if (place.shared) setGoal(place);
    else void put(place);
  }

  async function scanned(code: string) {
    setProblem(undefined);
    try {
      const found = await lookupLabel(supabase, code);
      const place = own.places.find((p) => p.id === found.target_id);
      if (!place || !own.canChange(place))
        return setProblem('That is not the label of one of these places.');
      pick(place);
    } catch (e) {
      setProblem(labelError(e));
    }
  }

  function toStorage() {
    setProblem(undefined);
    if (!ready()) return;
    if (rows.length > MAX_PICKUP_THINGS)
      return setProblem(`One pickup holds ${MAX_PICKUP_THINGS} things. Take some off this list.`);
    onStorage();
  }

  const outcome = problem && <Outcome text={problem} />;
  if (saving)
    return (
      <>
        <Body>
          Putting {them} in {goal?.name}…
        </Body>
        {snaps.sending ? <AddingNow snaps={snaps} /> : <ActivityIndicator color={colors.green} />}
      </>
    );
  // Saved, but for some of the photos. They cannot go anywhere else from here now.
  if (goal && rows.some((r) => r.added))
    return (
      <>
        {outcome}
        <Button label="Send the photos again" onPress={() => void put(goal)} />
        <Button
          label="Go on without them"
          variant="secondary"
          onPress={() => {
            leavePhotos();
            onPlaced(goal, areIn(many));
          }}
        />
      </>
    );
  if (goal)
    return (
      <>
        {goal.shared && <TeamsOrMine team={own.team} theirs={theirs} onChange={setTheirs} />}
        {outcome}
        <Button
          label={`Put ${rows.length === 1 ? 'it' : `all ${rows.length}`} in ${goal.name}`}
          onPress={() => void put(goal)}
        />
        <Button
          label="Choose another place"
          variant="secondary"
          onPress={() => {
            setProblem(undefined);
            setGoal(undefined);
            // A place that was made just now is in the list too.
            void own.reload();
          }}
        />
      </>
    );
  if (scanning)
    return (
      <>
        <Scanner prompt="Scan the label on the bin" onScan={(code) => void scanned(code)} />
        {outcome}
        <Button
          label="Pick from the list instead"
          variant="secondary"
          onPress={() => {
            setProblem(undefined);
            setScanning(false);
          }}
        />
      </>
    );

  function atHome() {
    if (own.problem)
      return (
        <>
          <Outcome text={own.problem} />
          <Button label="Try again" variant="secondary" onPress={() => void own.reload()} />
        </>
      );
    if (own.loading) return <ActivityIndicator color={colors.green} />;
    if (!canThings) return <Body>You cannot add things to these places now.</Body>;
    if (full)
      return (
        <>
          <Outcome text={full} />
          <GetUnlimited owner={own.owner} />
        </>
      );
    if (places.length === 0)
      return canPlaces ? (
        <>
          <Body muted>
            Start with where it is, such as Home. You can add areas, lockers and bins later.
          </Body>
          <AddPlace
            kind="site"
            parent={null}
            places={places}
            ownerId={own.ownerId}
            shared={!!own.shared}
            onAdded={(id, name) => pick({ id, name, kind: 'site', shared: !!own.shared })}
            onCancel={onBack}
          />
        </>
      ) : (
        <Body>There is no place to add things to yet.</Body>
      );
    return (
      <>
        <LinkRow
          icon="scan"
          label="Scan the label on a bin"
          onPress={() => {
            setProblem(undefined);
            setScanning(true);
          }}
        />
        <PlaceChoices choices={choicesForAdding(places)} onPick={pick} />
        {canPlaces && (
          <>
            <SectionTitle>Not in the list?</SectionTitle>
            <LinkRow
              icon="plus"
              label="Add an area, locker or bin"
              detail={`${count(rows.length, 'thing')} will wait here for you.`}
              onPress={() => router.navigate('/places')}
            />
          </>
        )}
      </>
    );
  }

  return (
    <>
      {outcome}
      <AddingNow snaps={snaps} />
      {storage && (
        <LinkRow icon="truck" label="In STOR.IST storage" detail={storage} onPress={toStorage} />
      )}
      <SectionTitle>
        {own.team
          ? 'At a place of the team'
          : own.owner
            ? `At ${firstName(own.owner)}’s own place`
            : 'At your own place'}
      </SectionTitle>
      {atHome()}
    </>
  );
}
