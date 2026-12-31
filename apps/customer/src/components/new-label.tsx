// A blank label was scanned. New makes what it is stuck on: a place, floor, area, shelf, bin or large
// thing. Replace puts it on something that is there already.
import { addOwnThings, itemName, labelOwn } from '@storage/api';
import {
  canAddPlace,
  canAddRoom,
  choicesForNew,
  choicesForThing,
  count,
  isRoom,
  nestedPlaces,
  PLACE_KIND,
  placeLine,
  thingsLeft,
  type MapKind,
  type OwnPlace,
  type PlaceChoice,
} from '@storage/core';
import * as Crypto from 'expo-crypto';
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { BackHandler, Platform, View } from 'react-native';
import { AddPlace } from '@/components/add-place';
import { BackScreen, goBack, SectionTitle } from '@/components/back-screen';
import { Confirm } from '@/components/confirm';
import { GetUnlimited } from '@/components/get-unlimited';
import { LinkRow } from '@/components/link-row';
import { PlaceChoices } from '@/components/place-choices';
import { Body, Button, Field, Outcome } from '@/components/primitives';
import { SearchField } from '@/components/search-field';
import { labelError, labelKind, type LabelTarget, type useOwnPlaces } from '@/lib/own-places';
import { supabase } from '@/lib/supabase';
import { useTeams } from '@/lib/teams';

type NewKind = Exclude<MapKind, 'spot'> | 'thing';
type Existing = { name: string; on: LabelTarget };
type Step =
  | { at: 'start' }
  | { at: 'kind' }
  | { at: 'where'; kind: NewKind }
  /** In no other place when it is a whole place itself. */
  | { at: 'name'; kind: NewKind; parent: OwnPlace | null }
  | { at: 'replace' }
  | { at: 'sure'; existing: Existing };

const KINDS: { kind: NewKind; label: string; detail: string }[] = [
  { kind: 'bin', label: 'Bin', detail: 'A bin, box or drawer' },
  { kind: 'shelf', label: 'Locker', detail: 'A locker, shelf or rack, for bins and things' },
  { kind: 'locker', label: 'Area', detail: 'A room, closet or crawlspace' },
  { kind: 'floor', label: 'Floor', detail: 'Upstairs, or the basement' },
  { kind: 'site', label: 'Place', detail: 'A home, garage or cabin' },
  { kind: 'thing', label: 'Large thing', detail: 'Too big for a bin, such as skis or a ladder' },
];
const wordFor = (kind: NewKind) =>
  kind === 'thing' ? 'large thing' : PLACE_KIND[kind].toLowerCase();

/** A search is only in the way of a short list. */
const LONG = 8;

export function NewLabel({
  code,
  own,
  onScanAgain,
}: {
  code: string;
  own: ReturnType<typeof useOwnPlaces>;
  onScanAgain: () => void;
}) {
  const { mine } = useTeams();
  // The steps so far, so that Back goes to the one before.
  const [steps, setSteps] = useState<Step[]>([{ at: 'start' }]);
  const step = steps.at(-1)!;
  const first = steps.length === 1;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [search, setSearch] = useState('');
  const [thing] = useState(() => Crypto.randomUUID());
  const [title, setTitle] = useState('');

  const go = (next: Step) => {
    setProblem(undefined);
    setSteps((all) => [...all, next]);
  };
  const back = () => {
    setProblem(undefined);
    setSteps((all) => all.slice(0, -1));
  };
  // The back button of an Android phone does the same as the one on the screen.
  useEffect(() => {
    if (first || Platform.OS !== 'android') return;
    const pressed = BackHandler.addEventListener('hardwareBackPress', () => {
      setProblem(undefined);
      setSteps((all) => all.slice(0, -1));
      return true;
    });
    return () => pressed.remove();
  }, [first]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setProblem(undefined);
    try {
      await action();
    } catch (e) {
      setProblem(labelError(e));
    } finally {
      setBusy(false);
    }
  }

  const openPlace = (id: string) => router.replace({ pathname: '/places/[id]', params: { id } });
  const openThing = (id: string) => router.replace({ pathname: '/item/[id]', params: { id } });

  const putOn = (on: LabelTarget) =>
    run(async () => {
      await labelOwn(supabase, code, on);
      if (on.kind === 'item') openThing(on.id);
      else openPlace(on.id);
    });
  // The label that is on it now stops working for good, so that is asked first.
  const pick = (existing: Existing, hasLabel: boolean) =>
    hasLabel ? go({ at: 'sure', existing }) : void putOn(existing.on);

  const addThing = (parent: OwnPlace) =>
    run(async () => {
      if (!title.trim()) return setProblem('Give it a name.');
      // Trying again with the same id adds it only once.
      await addOwnThings(supabase, parent.id, [
        { id: thing, title: title.trim(), size: 'oversized' },
      ]);
      await labelOwn(supabase, code, { kind: 'item', id: thing });
      openThing(thing);
    });

  // Where a new one can go. A whole place goes in nothing.
  const open = own.places.filter(own.canChange);
  const choicesFor = (kind: NewKind): PlaceChoice[] =>
    kind === 'thing'
      ? choicesForThing(
          open.filter((p) => p.kind !== 'spot'),
          { location_id: null, oversized: true },
        )
      : choicesForNew(open, kind);
  const { plan } = own;
  const sites = own.places.filter((p) => p.kind === 'site').length;
  /** The free plan has no room for another. */
  const full = (kind: NewKind) =>
    !!plan &&
    ((kind === 'site' && !canAddPlace(plan, sites)) ||
      (kind === 'locker' && !canAddRoom(plan)) ||
      (kind === 'thing' && thingsLeft(plan) === 0));
  const possible = KINDS.filter(({ kind }) =>
    kind === 'site' ? own.canPlaces : choicesFor(kind).some((c) => c.allowed),
  );
  const isFull = possible.some(({ kind }) => full(kind));

  const existing = nestedPlaces(own.listed)
    .map(({ place }) => place)
    .filter(own.canChange);
  const anything = existing.length + own.labelable.length > 0;

  const screen = {
    // Each step starts at the top.
    key: step.at,
    onBack: first ? goBack : back,
    loading: own.loading,
    problem: own.problem,
    onReload: own.loading ? own.reload : undefined,
  };
  const outcome = problem && <Outcome text={problem} />;
  // Swiping back would leave the screen, and lose the label that was scanned.
  const noSwipe = <Stack.Screen options={{ gestureEnabled: first }} />;

  if (step.at === 'kind')
    return (
      <BackScreen {...screen} key={screen.key} title="What is new?">
        {noSwipe}
        {possible
          .filter(({ kind }) => !full(kind))
          .map(({ kind, label, detail }) => (
            <LinkRow
              key={kind}
              label={label}
              detail={detail}
              onPress={() =>
                go(kind === 'site' ? { at: 'name', kind, parent: null } : { at: 'where', kind })
              }
            />
          ))}
        {isFull && plan && (
          <>
            <Body muted>
              {`The free plan has ${count(plan.free_rooms, 'place')}, ${count(plan.free_rooms, 'area')} and ${count(plan.free_things, 'thing')}.`}
            </Body>
            <GetUnlimited owner={own.owner} variant="secondary" />
          </>
        )}
      </BackScreen>
    );

  if (step.at === 'where')
    return (
      <BackScreen {...screen} key={screen.key} title={`Where is the new ${wordFor(step.kind)}?`}>
        {noSwipe}
        <PlaceChoices
          choices={choicesFor(step.kind)}
          onPick={(parent) => go({ at: 'name', kind: step.kind, parent })}
        />
      </BackScreen>
    );

  if (step.at === 'name') {
    const { kind, parent } = step;
    return (
      <BackScreen
        {...screen}
        key={screen.key}
        title={`New ${wordFor(kind)}`}
        detail={parent ? `In ${placeLine(own.places, parent.id)}` : undefined}
      >
        {noSwipe}
        {kind !== 'thing' ? (
          <AddPlace
            kind={kind}
            parent={parent}
            places={own.places}
            ownerId={own.ownerId}
            shared={!parent && !!own.shared}
            team={
              !parent && !own.owner && (mine.shared || mine.name)
                ? (mine.name ?? 'My team')
                : undefined
            }
            newLabel={code}
            onAdded={openPlace}
            onCancel={back}
          />
        ) : (
          parent && (
            <>
              <Field
                label="Name of the thing"
                value={title}
                onChangeText={(t) => {
                  setTitle(t);
                  setProblem(undefined);
                }}
                maxLength={120}
              />
              {outcome}
              <Button label="Add it" busy={busy} onPress={() => void addThing(parent)} />
              <Body muted>You can add a photo of it after this.</Body>
            </>
          )
        )}
      </BackScreen>
    );
  }

  if (step.at === 'sure')
    return (
      <BackScreen {...screen} key={screen.key} title={`Label for ${step.existing.name}`}>
        {noSwipe}
        {outcome}
        <Confirm
          question={`Replace the label on ${step.existing.name}?`}
          detail="The old label stops working, and cannot be used again."
          yes="Yes, replace it"
          no="Keep the old one"
          busy={busy}
          onYes={() => void putOn(step.existing.on)}
          onNo={back}
        />
      </BackScreen>
    );

  if (step.at === 'replace') {
    const words = search.trim().toLowerCase();
    const fits = (name: string) => name.toLowerCase().includes(words);
    const places = existing.filter((p) => fits(p.name));
    const things = own.labelable.filter((t) => fits(itemName(t)));
    const placeRow = (p: OwnPlace) => (
      <LinkRow
        key={p.id}
        icon={isRoom(p.kind) && !own.placePhoto(p) ? 'home' : undefined}
        photo={own.placePhoto(p)}
        label={p.name}
        detail={[PLACE_KIND[p.kind], placeLine(own.places, p.parent_id)]
          .filter(Boolean)
          .join(' · ')}
        onPress={() =>
          pick({ name: p.name, on: { kind: labelKind(p.kind), id: p.id } }, p.label !== null)
        }
      />
    );
    const bare = places.filter((p) => p.label === null);
    const labelled = places.filter((p) => p.label !== null);
    return (
      <BackScreen {...screen} key={screen.key} title="Which one gets this label?">
        {noSwipe}
        {existing.length + own.labelable.length > LONG && (
          <SearchField label="Search by name" value={search} onChange={setSearch} />
        )}
        {outcome}
        {bare.length > 0 && <SectionTitle>Has no label yet</SectionTitle>}
        {bare.map(placeRow)}
        {labelled.length > 0 && <SectionTitle>Has a label now</SectionTitle>}
        {labelled.map(placeRow)}
        {things.length > 0 && <SectionTitle>Things in no bin</SectionTitle>}
        {things.map((t) => (
          <LinkRow
            key={t.id}
            photo={own.photoOf(t)}
            label={itemName(t)}
            detail={[t.label_id && 'Has a label', placeLine(own.places, t.location?.id ?? null)]
              .filter(Boolean)
              .join(' · ')}
            onPress={() =>
              pick({ name: itemName(t), on: { kind: 'item', id: t.id } }, t.label_id !== null)
            }
          />
        ))}
        {places.length + things.length === 0 && <Body>Nothing has that name.</Body>}
      </BackScreen>
    );
  }

  return (
    <BackScreen {...screen} key={screen.key} title="A new label">
      {noSwipe}
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Button label="New" icon="plus" onPress={() => go({ at: 'kind' })} />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            label="Replace"
            icon="turn"
            variant="secondary"
            disabled={!anything}
            onPress={() => go({ at: 'replace' })}
          />
        </View>
      </View>
      <Body muted>
        New adds what you stuck it on: a bin, locker, area, floor, place or large thing.
      </Body>
      <Body muted>Replace puts it on something you have here already.</Body>
      <Button label="Scan another label" variant="secondary" onPress={onScanAgain} />
    </BackScreen>
  );
}
