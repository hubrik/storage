// One place of their own: what is in it, and adding to it.
import {
  changeOwnPlaceKind,
  GIVE_BIN_DETAIL,
  giveBin,
  inventoryOf,
  itemName,
  moveOwnFloor,
  moveOwnPlace,
  ownerMark,
  pickupOwnPlace,
  placeOwnBin,
  placeMark,
  placeNameSchema,
  removeOwnPlace,
  renameOwnPlace,
  shareOwnPlace,
  teamKey,
  whoseBin,
  whosePlace,
  type WhoseBin,
} from '@storage/api';
import {
  aPlace,
  CAN_ADD,
  canAddRoom,
  choicesForPlace,
  count,
  isRoom,
  levelOf,
  onMap,
  otherKind,
  ownPlacesIn,
  ownShelfGrid,
  PLACE_KIND,
  placeCanUseLabel,
  placeLine,
  placeNeedsLabel,
  placeSizeText,
  placesToOffer,
  withInside,
  type MapKind,
  type OwnPlace,
  type ShelfGrid,
  type ShelfPlace,
} from '@storage/core';
import { radii } from '@storage/ui';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Text, View, type ScrollView } from 'react-native';
import { AddPlace } from '@/components/add-place';
import { BackScreen, goBack, SectionTitle } from '@/components/back-screen';
import { Confirm } from '@/components/confirm';
import { GetUnlimited } from '@/components/get-unlimited';
import { LinkRow } from '@/components/link-row';
import { PhotoLayer } from '@/components/photo-viewer';
import { PlaceChoices } from '@/components/place-choices';
import { ChangePlacePhoto, ChangePlaceSize, PlaceDetails } from '@/components/place-details';
import { BookPickup, ToStorage } from '@/components/to-storage';
import { Body, Button, Field, Outcome } from '@/components/primitives';
import { WhoseThingSection } from '@/components/whose-thing';
import { ShelfFront } from '@/components/shelf-front';
import { ShelfSpots } from '@/components/shelf-spots';
import { type } from '@/lib/fonts';
import { useHosting } from '@/lib/hosting';
import { labelKind, placeDetail, SITE_URL, useOwnPlaces } from '@/lib/own-places';
import { useOneOnRight } from '@/lib/one-on-right';
import { useSession } from '@/lib/session';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { useTeams } from '@/lib/teams';
import { themedStyles } from '@/lib/theme';

type Open =
  | { what: 'add'; kind: MapKind }
  /** On which level of a shelf a bin goes. */
  | { what: 'spot'; shelf: OwnPlace }
  | { what: 'owner'; belongs: WhoseBin }
  | { what: 'settings' | 'rename' | 'photo' | 'size' | 'move' | 'remove' | 'share' };

/** "Bin, level 2" */
const kindAndLevel = (places: OwnPlace[], place: OwnPlace) => {
  const level = levelOf(places, place);
  return level ? `${PLACE_KIND[place.kind]}, level ${level}` : PLACE_KIND[place.kind];
};

export default function PlaceScreen() {
  return (
    <PhotoLayer>
      <Place />
    </PhotoLayer>
  );
}

function Place() {
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const own = useOwnPlaces();
  const userId = useSession().session?.user.id ?? '';
  const { places, things, canThings, plan } = own;
  const { hosting } = useHosting();
  const { all: lists, current, choose, mine, reload: reloadTeams } = useTeams();
  const [open, setOpen] = useState<Open>();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; ok?: boolean; book?: boolean }>();

  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  // What happened is said at the top, and the button may be far down.
  useEffect(() => {
    if (result) page.current?.scrollTo({ y: 0, animated: true });
  }, [result]);

  const place = places.find((p) => p.id === id);
  const canPlaces = !!place && own.canChange(place);
  // Its label or a thing in it may lead here while someone else's things are chosen.
  const [looked, setLooked] = useState(false);
  const missing = !place && !own.loading && !own.problem;
  useEffect(() => {
    if (!missing) return;
    let gone = false;
    whosePlace(supabase, id)
      .then((whose) => {
        const there = whose && inventoryOf(lists, whose.owner_id, whose.shared);
        if (gone) return;
        if (there && there.ownerId !== current.ownerId) choose(there.key);
        else setLooked(true);
      })
      .catch(() => !gone && setLooked(true));
    return () => {
      gone = true;
    };
  }, [missing, id, lists, current.ownerId, choose]);
  const { oneOnRight } = useOneOnRight(places, id);
  // Back from scanning a label for it: say that it worked. Undefined until the place is loaded.
  const [label, setLabel] = useState<string | null>();
  if (place && place.label !== label) {
    setLabel(place.label);
    if (label !== undefined && place.label) {
      setOpen(undefined);
      setResult({
        text: label
          ? `${place.name} has a new label now. The old one stopped working.`
          : `${place.name} has a label now. Scan it to see what is in here.`,
        ok: true,
      });
    }
  }
  if (!place)
    return (
      <BackScreen
        title={looked ? 'This place is gone' : ''}
        loading={!looked && !own.problem}
        problem={own.problem}
        onReload={own.reload}
      />
    );

  const word = PLACE_KIND[place.kind].toLowerCase();
  const inside = ownPlacesIn(places, place.id);
  const here = things.filter((t) => t.location?.id === place.id);
  const all = new Set(withInside(places, place.id).map((p) => p.id));
  const holding = things.filter((t) => t.location && all.has(t.location.id));
  // Someone else's goes on their own pickup, not on this one.
  const sendable = holding.filter(
    (t) => own.owners[t.id]?.can_change && t.owner_id === own.ownerId,
  );
  const listed = sendable.filter((t) => t.to_storage_at).length;
  const leaving = own.leaving.filter((t) => t.home_location_id && all.has(t.home_location_id));
  const needsLabel = placeNeedsLabel(place);
  const above = placeLine(places, place.parent_id);
  const spot = onMap(places, place.id);
  const level = levelOf(places, place);
  const holds = [level && `Level ${level}`, placeDetail(places, place)].filter(Boolean).join(' · ');
  const grid = place.kind === 'shelf' ? ownShelfGrid(places, place) : null;
  // From the top down.
  const floors =
    place.kind === 'floor'
      ? ownPlacesIn(places, place.parent_id).filter((p) => p.kind === 'floor')
      : [];
  const openPlace = (to: string) => router.push({ pathname: '/places/[id]', params: { id: to } });

  // Only the iPhone app may sell more. Elsewhere it is shown as what the free plan has.
  const noRoom = CAN_ADD[place.kind].includes('locker') && !!plan && !canAddRoom(plan);

  // Store other people's things here: while they can apply, and for the one they offer.
  const offers =
    !own.owner &&
    placesToOffer([place]).length > 0 &&
    (hosting?.application ? hosting.application.location_id === place.id : hosting?.can_apply);

  const becomes = otherKind(places, place, !!plan && canAddRoom(plan));

  const inSettings = !!open && open.what !== 'add';

  function start(next: Open | undefined) {
    setResult(undefined);
    setOpen(next);
    // The settings are at the top, and the icon also shows halfway down.
    if (next && next.what !== 'add') page.current?.scrollTo({ y: 0, animated: true });
  }

  async function run(action: () => Promise<unknown>, done: string | (() => void), book?: boolean) {
    setBusy(true);
    setResult(undefined);
    try {
      await action();
      setOpen(undefined);
      if (typeof done === 'function') return done();
      await own.reload();
      setResult({ text: done, ok: true, book });
    } catch (e) {
      setResult({ text: plainError(e) });
    } finally {
      setBusy(false);
    }
  }

  /** All that is in it, on the list for a pickup or off it. */
  const toStorage = (on: boolean) =>
    void run(
      () => pickupOwnPlace(supabase, place.id, on),
      on
        ? `${count(sendable.length, 'thing')} from ${place.name} ${sendable.length === 1 ? 'is' : 'are'} on your pickup list.`
        : `Nothing from ${place.name} is on your pickup list now.`,
      on,
    );

  const teamsName = own.owner === null ? (mine.name ?? 'your team') : current.team;
  /** Given to the team, or taken back. */
  const share = (shared: boolean) =>
    void run(
      async () => {
        await shareOwnPlace(supabase, place.id, shared);
        await reloadTeams();
        // So that going back shows the list it is in now.
        if (own.ownerId) choose(shared ? teamKey(own.ownerId) : own.ownerId);
      },
      shared
        ? `${place.name} belongs to ${teamsName} now, with everything of yours in it.`
        : `${place.name} is only yours now, with everything in it.`,
    );

  /** Onto a level of a shelf: another one, or the one it is on. */
  const putOn = (shelf: OwnPlace) => (grid: ShelfGrid, to: ShelfPlace) =>
    void run(
      () => placeOwnBin(supabase, place.id, shelf.id, grid, to),
      `${place.name} is on level ${to.level} of ${shelf.name} now.`,
    );
  // A bin on a shelf with levels can also go to another level of that same shelf.
  const itsShelf =
    place.kind === 'bin'
      ? places.find((p) => p.id === place.parent_id && ownShelfGrid(places, p))
      : undefined;
  /** Of a bin that is not the team's. */
  const binOwner = own.binOwners[place.id];
  // Who has the account can give it to anyone on the team, and whose it is can give it back.
  const canGive =
    place.kind === 'bin' && place.shared && (own.owner === null || binOwner?.whose === null);
  async function openOwner() {
    setBusy(true);
    setResult(undefined);
    try {
      const belongs = await whoseBin(supabase, id);
      if (belongs) start({ what: 'owner', belongs });
      else await own.reload();
    } catch (e) {
      setResult({ text: plainError(e) });
    } finally {
      setBusy(false);
    }
  }

  const scanLabel = () => {
    router.push({
      pathname: '/places/scan',
      params: {
        kind: labelKind(place.kind),
        target: place.id,
        name: place.name,
        ...(place.label && { again: 'yes' }),
      },
    });
  };

  return (
    <BackScreen
      ref={page}
      title={place.name}
      link={
        place.shared
          ? {
              icon: binOwner ? 'person' : 'people',
              label: placeMark(binOwner),
              onPress: () => (canGive ? void openOwner() : router.push('/team')),
            }
          : undefined
      }
      settings={
        canPlaces
          ? {
              label: inSettings ? 'Close the settings' : `Settings of ${place.name}`,
              open: inSettings,
              onPress: () => start(inSettings ? undefined : { what: 'settings' }),
            }
          : undefined
      }
      where={
        spot
          ? {
              text: `In ${above}`,
              onPress: () =>
                router.push({
                  pathname: '/places/map',
                  params: { id: spot.room.id, place: place.id },
                }),
            }
          : undefined
      }
      detail={spot || !above ? holds : `In ${above} · ${holds}`}
      detailLink={
        isRoom(place.kind) && inside.length > 0
          ? {
              icon: 'map',
              label: 'Show map',
              onPress: () => router.push({ pathname: '/places/map', params: { id: place.id } }),
            }
          : undefined
      }
      onReload={own.reload}
    >
      {result && <Outcome text={result.text} ok={result.ok} />}
      {result?.book && <BookPickup />}
      {open?.what === 'share' && (
        <Confirm
          question={
            place.shared ? `Make ${place.name} only yours?` : `Share ${place.name} with your team?`
          }
          detail={
            place.shared
              ? 'Your team stops seeing it and everything in it, except people you let see everything. What belongs to someone else stays on their own list.'
              : `It belongs to ${teamsName} then, with everything of yours in it. Everyone on the team sees it, and those who manage can change it. Your account still pays for the plan, and money from sales comes to you.`
          }
          yes={place.shared ? 'Yes, only mine' : 'Yes, share it'}
          no="Keep it as it is"
          busy={busy}
          onYes={() => share(!place.shared)}
          onNo={() => start(undefined)}
        />
      )}
      {open?.what === 'owner' && (
        <>
          <WhoseThingSection
            name={place.name}
            belongs={open.belongs}
            userId={userId}
            detail={GIVE_BIN_DETAIL}
            onGive={async (to) => {
              await giveBin(supabase, place.id, to);
              await own.reload();
              setOpen(undefined);
              setResult({
                text:
                  to.whose === null
                    ? `${place.name} is yours now.`
                    : `${place.name} belongs to ${to.whose} now.`,
                ok: true,
              });
            }}
          />
          <Button label="Cancel" variant="secondary" onPress={() => start(undefined)} />
        </>
      )}
      {open?.what === 'settings' && (
        <>
          <SectionTitle>Settings</SectionTitle>
          <Button
            label="Rename it"
            variant="secondary"
            onPress={() => {
              setName(place.name);
              start({ what: 'rename' });
            }}
          />
          <Button
            label={place.photo_path ? 'Change photo' : 'Add a photo'}
            variant="secondary"
            onPress={() => start({ what: 'photo' })}
          />
          <Button
            label={placeSizeText(place.kind, place) ? 'Change size' : 'Add the size'}
            variant="secondary"
            onPress={() => start({ what: 'size' })}
          />
          <Button
            label={place.label ? 'Change the label' : 'Add a label'}
            variant="secondary"
            onPress={scanLabel}
          />
          {place.kind !== 'site' && (
            <Button label="Move it" variant="secondary" onPress={() => start({ what: 'move' })} />
          )}
          {floors.length > 1 &&
            [true, false]
              .filter((up) => place.id !== floors.at(up ? 0 : -1)?.id)
              .map((up) => (
                <Button
                  key={String(up)}
                  label={up ? 'Move it up a floor' : 'Move it down a floor'}
                  variant="secondary"
                  busy={busy}
                  onPress={() =>
                    void run(
                      () => moveOwnFloor(supabase, place.id, up),
                      `${place.name} is one floor ${up ? 'higher' : 'lower'} now.`,
                    )
                  }
                />
              ))}
          {becomes && (
            <Button
              label={`Change it to ${aPlace(becomes)}`}
              variant="secondary"
              busy={busy}
              onPress={() =>
                void run(
                  () => changeOwnPlaceKind(supabase, place.id, becomes),
                  becomes === 'floor'
                    ? `${place.name} is a floor now, with everything in it. It is on top: move it down if it is lower.`
                    : `${place.name} is an area now, with everything in it.`,
                )
              }
            />
          )}
          {canGive && (
            <Button
              label="Change the owner"
              variant="secondary"
              busy={busy}
              onPress={() => void openOwner()}
            />
          )}
          {!own.owner && isRoom(place.kind) && (
            <Button
              label={place.shared ? 'Make it only mine' : 'Make it a shared space'}
              variant="secondary"
              onPress={() => start({ what: 'share' })}
            />
          )}
          {offers && (
            <Button
              label={hosting?.application ? 'Hosting' : 'Offer it as a host'}
              variant="secondary"
              onPress={() => router.push({ pathname: '/places/host', params: { place: place.id } })}
            />
          )}
          <Button label="Remove it" variant="secondary" onPress={() => start({ what: 'remove' })} />
        </>
      )}
      {open?.what === 'photo' && (
        <ChangePlacePhoto
          place={place}
          onChanged={() => run(async () => undefined, 'The photo is changed.')}
          onCancel={() => start(undefined)}
        />
      )}
      {open?.what === 'size' && (
        <ChangePlaceSize
          place={place}
          onChanged={() => run(async () => undefined, 'The size is saved.')}
          onCancel={() => start(undefined)}
        />
      )}
      {open?.what === 'rename' && (
        <>
          <Field label="New name" value={name} onChangeText={setName} maxLength={60} autoFocus />
          <Button
            label="Save the name"
            busy={busy}
            onPress={() => {
              const next = placeNameSchema.safeParse(name);
              if (!next.success) return setResult({ text: next.error.issues[0]!.message });
              void run(
                () => renameOwnPlace(supabase, place.id, next.data),
                `It is called ${next.data} now.`,
              );
            }}
          />
          <Button label="Cancel" variant="secondary" onPress={() => start(undefined)} />
        </>
      )}
      {open?.what === 'move' && (
        <>
          <SectionTitle>{`Where does ${place.name} go?`}</SectionTitle>
          {sendable.length > 0 && (
            <ToStorage
              detail={`Puts ${sendable.length === 1 ? 'the thing' : `the ${sendable.length} things`} in it on your pickup list. ${place.name} itself stays here.`}
              on={listed === sendable.length}
              busy={busy}
              onChange={toStorage}
            />
          )}
          {itsShelf && (
            <>
              <SectionTitle>{`In ${itsShelf.name}, where it is now`}</SectionTitle>
              <ShelfSpots
                places={places}
                shelf={itsShelf}
                bin={place}
                busy={busy}
                onPick={putOn(itsShelf)}
              />
              <SectionTitle>Somewhere else</SectionTitle>
            </>
          )}
          <PlaceChoices
            choices={choicesForPlace(places, place)}
            onPick={(to) =>
              place.kind === 'bin' && ownShelfGrid(places, to)
                ? start({ what: 'spot', shelf: to })
                : void run(
                    () => moveOwnPlace(supabase, place.id, to.id),
                    `${place.name} is in ${to.name} now, with everything in it.`,
                  )
            }
          />
          <Button label="Cancel" variant="secondary" onPress={() => start(undefined)} />
        </>
      )}
      {open?.what === 'spot' && (
        <>
          <SectionTitle>{`Where in ${open.shelf.name} does ${place.name} go?`}</SectionTitle>
          <ShelfSpots
            places={places}
            shelf={open.shelf}
            bin={place}
            busy={busy}
            onPick={putOn(open.shelf)}
          />
          <Button
            label="Choose another place"
            variant="secondary"
            onPress={() => start({ what: 'move' })}
          />
        </>
      )}
      {open?.what === 'remove' && (
        <Confirm
          question={`Remove ${place.name}?`}
          detail={
            inside.length > 0
              ? 'The empty places in it go too, and their labels stop working.'
              : place.label
                ? 'Its label stops working.'
                : undefined
          }
          yes="Yes, remove it"
          no="Keep it"
          busy={busy}
          onYes={() => void run(() => removeOwnPlace(supabase, places, place.id), goBack)}
          onNo={() => start(undefined)}
        />
      )}
      {/* On their own while they are open, so that Remove it is not next to Add things. */}
      {!inSettings && (
        <>
          <PlaceDetails place={place} photo={own.placePhoto(place)} />

          {placeCanUseLabel(place) && (canPlaces || needsLabel) && (
            <View style={styles.noLabel}>
              <Text style={styles.noLabelTitle}>This {word} has no label yet</Text>
              <Body>
                {needsLabel
                  ? 'Everything in it is found by that label, so put one on before you add things.'
                  : 'Put one on it, and a scan shows what is in here.'}
              </Body>
              {canPlaces && (
                <Button
                  label="Add a label"
                  icon="scan"
                  // Where things can go in without one, adding those stays the main button.
                  variant={needsLabel ? 'primary' : 'secondary'}
                  onPress={scanLabel}
                />
              )}
            </View>
          )}
          {canThings && !needsLabel && open?.what !== 'add' && (
            <Button
              label="Add things"
              onPress={() =>
                router.push({ pathname: '/places/add-things', params: { id: place.id } })
              }
            />
          )}
          {place.shared && !binOwner && own.owner && teamsName && (
            <Body muted>Belongs to {teamsName}.</Body>
          )}

          {grid && inside.length > 0 && oneOnRight !== undefined && (
            <ShelfFront
              shelf={place}
              grid={grid}
              places={inside}
              oneOnRight={oneOnRight}
              onOpen={openPlace}
            />
          )}
          {place.kind === 'shelf' && inside.length > 0 && canPlaces && !own.owner && (
            <Button
              label={grid ? 'Arrange it on the website' : 'Set its levels on the website'}
              variant="secondary"
              onPress={() => void WebBrowser.openBrowserAsync(`${SITE_URL}/places/map/${place.id}`)}
            />
          )}
          {inside.map((p) => (
            <LinkRow
              key={p.id}
              photo={own.placePhoto(p)}
              label={p.name}
              detail={[
                placeDetail(places, p, kindAndLevel(places, p)),
                own.binOwners[p.id] && placeMark(own.binOwners[p.id]),
              ]
                .filter(Boolean)
                .join(' · ')}
              mark={placeNeedsLabel(p) ? 'Needs a label' : undefined}
              onPress={() => openPlace(p.id)}
            />
          ))}
          {canPlaces &&
            (open?.what === 'add' ? (
              <AddPlace
                key={open.kind}
                kind={open.kind}
                parent={place}
                places={places}
                onCancel={() => start(undefined)}
                onAdded={(_, added) => void run(async () => undefined, `${added} is added.`)}
              />
            ) : (
              CAN_ADD[place.kind]
                .filter((k) => k !== 'locker' || !noRoom)
                .map((k) => (
                  <Button
                    key={k}
                    label={`Add ${aPlace(k)}`}
                    variant="secondary"
                    onPress={() => start({ what: 'add', kind: k })}
                  />
                ))
            ))}

          {canPlaces && noRoom && plan && (
            <>
              <Body muted>The free plan has {count(plan.free_rooms, 'area')}.</Body>
              <GetUnlimited owner={own.owner} />
            </>
          )}

          {here.length > 0 && (
            <>
              <SectionTitle>
                {inside.length > 0 || CAN_ADD[place.kind].length > 0
                  ? `Things in no bin (${here.length})`
                  : `In it (${here.length})`}
              </SectionTitle>
              {here.map((t) => (
                <LinkRow
                  key={t.id}
                  photo={own.photoOf(t)}
                  label={itemName(t)}
                  detail={[
                    ownerMark(own.owners[t.id], !!binOwner),
                    t.to_storage_at && 'On your pickup list',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  onPress={() => router.push({ pathname: '/item/[id]', params: { id: t.id } })}
                />
              ))}
            </>
          )}
          {leaving.length > 0 && (
            <Body muted>
              {`${count(leaving.length, 'thing')} from here ${leaving.length === 1 ? 'is' : 'are'} booked for a pickup, or on the way to our storage.`}
            </Body>
          )}
          {inside.length + here.length + leaving.length === 0 && !needsLabel && (
            <Body muted>Nothing in it yet.</Body>
          )}
        </>
      )}
    </BackScreen>
  );
}

const useStyles = themedStyles((colors) => ({
  noLabel: {
    padding: 16,
    gap: 10,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.saleTint,
  },
  noLabelTitle: { fontFamily: type.semibold, fontSize: 17, lineHeight: 23, color: colors.ink },
}));
