// One place of their own: what it looks like, where it is, what is in it, and what it is, on one page.
import {
  canMove,
  changeOwnPlaceKind,
  giveBin,
  inventoryOf,
  itemName,
  moveOwnFloor,
  moveOwnPlace,
  ownerMark,
  pickupOwnPlace,
  placeMark,
  placeNameSchema,
  placeOwnBin,
  removeOwnPlace,
  removePlacePhoto,
  renameOwnPlace,
  setPlacePhoto,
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
  placeLine,
  placeNeedsLabel,
  placesToOffer,
  withInside,
  type MapKind,
  type OwnPlace,
  type ShelfGrid,
  type ShelfPlace,
} from '@storage/core';
import { touch } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  Text,
  View,
  type ScrollView,
} from 'react-native';
import { AddPhotoSheet } from '@/components/add-photo-sheet';
import { AddPlace } from '@/components/add-place';
import { BackScreen, goBack, SectionTitle } from '@/components/back-screen';
import { CheckRow } from '@/components/check-row';
import { ChosenCount } from '@/components/chosen-actions';
import { MoveSheet } from '@/components/chosen-sheets';
import { Confirm } from '@/components/confirm';
import { DangerLine } from '@/components/delete-thing';
import { GetUnlimited } from '@/components/get-unlimited';
import { LineIcon } from '@/components/line-icon';
import { LinkRow } from '@/components/link-row';
import { PhotoLayer, useShowPhotos } from '@/components/photo-viewer';
import { CardButton, CardButtons, PlaceCard } from '@/components/place-card';
import { PlaceChoices } from '@/components/place-choices';
import { PlaceFacts, type PlaceFact } from '@/components/place-facts';
import { PlacePicture, PlaceTile } from '@/components/place-picture';
import { BookPickup, ToStorage } from '@/components/to-storage';
import { Body, Button, Field, Outcome } from '@/components/primitives';
import { ShelfFront } from '@/components/shelf-front';
import { ShelfSpots } from '@/components/shelf-spots';
import { Pill } from '@/components/shop-filters';
import { SlidingPage } from '@/components/slide-away';
import { type } from '@/lib/fonts';
import { useHosting } from '@/lib/hosting';
import { labelKind, placeDetail, SITE_URL, useOwnPlaces } from '@/lib/own-places';
import { useOneOnRight } from '@/lib/one-on-right';
import { pickPhoto } from '@/lib/photos';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { tapped } from '@/lib/tap';
import { useTeams } from '@/lib/teams';
import { themedStyles, useColors } from '@/lib/theme';

/** What is open to be changed. One at a time. */
type Open =
  | { what: 'add'; kind: MapKind }
  /** On which level of a shelf a bin goes. */
  | { what: 'spot'; shelf: OwnPlace }
  | { what: 'whose'; belongs: WhoseBin }
  | { what: 'name' | 'move' | 'share' | 'remove' | Exclude<PlaceFact, 'whose'> };

/** What came of it shows next to what it is about. At the top also what was asked for further down. */
type Where = 'top' | 'inside' | 'about' | 'end';
type Result = { where: Where; text: string; ok?: boolean; book?: boolean };

/** "Bin, level 2" */
const kindAndLevel = (places: OwnPlace[], place: OwnPlace) => {
  const level = levelOf(places, place);
  return level ? `${PLACE_KIND[place.kind]}, level ${level}` : PLACE_KIND[place.kind];
};

/** "a locker or a bin", "an area, a bin or a floor" */
const anyOf = (kinds: MapKind[]) => {
  const all = kinds.map(aPlace);
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} or ${all.at(-1)}` : (all[0] ?? '');
};

export default function PlaceScreen() {
  return (
    <PhotoLayer>
      <Place />
    </PhotoLayer>
  );
}

function Place() {
  const colors = useColors();
  const styles = useStyles();
  const showPhotos = useShowPhotos();
  const { id, saved } = useLocalSearchParams<{
    id: string;
    /** What was put in it just now. */ saved?: string;
  }>();
  const own = useOwnPlaces();
  const userId = useSession().session?.user.id ?? '';
  const { places, things, canThings, plan } = own;
  const { hosting } = useHosting();
  const { all: lists, current, choose, mine, reload: reloadTeams } = useTeams();
  const [open, setOpen] = useState<Open>();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  /** The things in it to move together, while they are being chosen. */
  const [chosen, setChosen] = useState<ReadonlySet<string>>();
  const [movingThings, setMovingThings] = useState(false);
  /** Whether they are choosing where a new photo comes from. */
  const [addingPhoto, setAddingPhoto] = useState(false);
  const [result, setResult] = useState<Result | undefined>(
    saved ? { where: 'top', text: saved, ok: true } : undefined,
  );

  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  // The button may be far down.
  useEffect(() => {
    if (result?.where === 'top') page.current?.scrollTo({ y: 0, animated: true });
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
        where: 'top',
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

  const inside = ownPlacesIn(places, place.id);
  const here = things.filter((t) => t.location?.id === place.id);
  // Someone else's in a shared place may be theirs to move only.
  const movable = here.filter((t) => canMove(t) && (own.owners[t.id]?.can_move ?? canThings));
  const choosing = chosen !== undefined && movable.length > 0;
  // One that went in the meantime is not in it any more.
  const picked = movable.filter((t) => chosen?.has(t.id));
  const allChosen = picked.length === movable.length;
  const all = new Set(withInside(places, place.id).map((p) => p.id));
  const holding = things.filter((t) => t.location && all.has(t.location.id));
  // Someone else's goes on their own pickup, not on this one.
  const sendable = holding.filter(
    (t) => own.owners[t.id]?.can_change && t.owner_id === own.ownerId,
  );
  const listed = sendable.filter((t) => t.to_storage_at).length;
  const leaving = own.leaving.filter((t) => t.home_location_id && all.has(t.home_location_id));
  const parent = places.find((p) => p.id === place.parent_id);
  const level = levelOf(places, place);
  /** Of a room with something in it, its own map. Of the rest, where it is on the map around it. */
  const spot = onMap(places, place.id);
  const map =
    isRoom(place.kind) && inside.length > 0
      ? { id: place.id }
      : spot
        ? { id: spot.room.id, place: place.id }
        : undefined;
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

  const kinds = canPlaces ? CAN_ADD[place.kind].filter((k) => k !== 'locker' || !noRoom) : [];

  function start(next: Open | undefined) {
    setResult(undefined);
    setOpen(next);
  }

  function tick(ids: string[], on: boolean) {
    tapped();
    setChosen((was) => {
      const next = new Set(was);
      for (const t of ids)
        if (on) next.add(t);
        else next.delete(t);
      return next;
    });
  }

  async function run(
    where: Where,
    action: () => Promise<unknown>,
    done: string | (() => void),
    book?: boolean,
  ) {
    setBusy(true);
    setResult(undefined);
    try {
      await action();
      setOpen(undefined);
      if (typeof done === 'function') return done();
      await own.reload();
      setResult({ where, text: done, ok: true, book });
    } catch (e) {
      setResult({ where, text: plainError(e) });
    } finally {
      setBusy(false);
    }
  }

  /** All that is in it, on the list for a pickup or off it. */
  const toStorage = (on: boolean) =>
    void run(
      'top',
      () => pickupOwnPlace(supabase, place.id, on),
      on
        ? `${count(sendable.length, 'thing')} from ${place.name} ${sendable.length === 1 ? 'is' : 'are'} on your pickup list.`
        : `Nothing from ${place.name} is on your pickup list now.`,
      on,
    );

  const teamsName = mine.name ?? 'your team';
  /** Given to the team, or taken back. */
  const share = (shared: boolean) =>
    void run(
      'about',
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
      'top',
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
      if (belongs) setOpen({ what: 'whose', belongs });
      else await own.reload();
    } catch (e) {
      setResult({ where: 'about', text: plainError(e) });
    } finally {
      setBusy(false);
    }
  }

  async function addPhoto(source: 'camera' | 'library') {
    setBusy(true);
    setResult(undefined);
    try {
      const jpeg = await pickPhoto(source);
      if (!jpeg) return;
      await setPlacePhoto(supabase, id, Crypto.randomUUID(), jpeg);
      await own.reload();
    } catch (e) {
      setResult({ where: 'top', text: plainError(e) });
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

  const resultAt = (where: Where) =>
    result?.where === where && (
      <>
        <Outcome text={result.text} ok={result.ok} />
        {result.book && <BookPickup />}
      </>
    );

  const photo = own.placePhoto(place) ?? (place.photo_path ? null : undefined);
  const things3 = own.photosIn(place, 3);
  const pictured = photo !== undefined || things3.length > 0;
  const photoWords = place.photo_path ? 'Change the photo' : 'Add a photo';
  const moving = open?.what === 'move' || open?.what === 'spot';
  const showMove = canPlaces && place.kind !== 'site' && !moving;
  const nothing = inside.length + here.length + leaving.length === 0;
  const fact =
    open?.what === 'share'
      ? 'sees'
      : open && !['add', 'spot', 'name', 'move', 'remove'].includes(open.what)
        ? (open.what as PlaceFact)
        : undefined;

  return (
    <>
      <SlidingPage
        ref={page}
        color={colors.white}
        over
        above={12}
        keyboardDismissMode="on-drag"
        footer={
          choosing && (
            <View style={styles.bar}>
              <ChosenCount
                count={picked.length}
                all={movable.length}
                allChosen={allChosen}
                onAll={() =>
                  tick(
                    movable.map((t) => t.id),
                    !allChosen,
                  )
                }
                onCancel={() => setChosen(undefined)}
              />
              <Button
                label={picked.length > 0 ? `Move ${count(picked.length, 'thing')}` : 'Move'}
                disabled={picked.length === 0}
                onPress={() => setMovingThings(true)}
              />
            </View>
          )
        }
        refreshControl={(top) => (
          <RefreshControl
            refreshing={false}
            progressViewOffset={top}
            onRefresh={() => void own.reload()}
            tintColor={colors.green}
          />
        )}
        header={
          <View pointerEvents="box-none" style={styles.over}>
            {canPlaces && pictured && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={photoWords}
                disabled={busy}
                onPress={() => setAddingPhoto(true)}
                style={styles.round}
              >
                {busy ? (
                  <ActivityIndicator color={colors.green} />
                ) : (
                  <LineIcon name="camera" size={20} />
                )}
              </Pressable>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={goBack}
              style={[styles.round, { marginLeft: 'auto' }]}
            >
              <LineIcon name="close" size={18} />
            </Pressable>
          </View>
        }
      >
        <View style={{ marginHorizontal: -20 }}>
          <PlacePicture
            name={place.name}
            photo={photo}
            things={things3}
            onLook={() =>
              photo &&
              showPhotos({
                title: place.name,
                photos: [{ key: photo.path ?? photo.url, url: photo.url }],
              })
            }
            onAdd={canPlaces ? () => setAddingPhoto(true) : undefined}
            busy={busy}
          />
        </View>

        <View style={styles.heading}>
          <Text accessibilityRole="header" style={styles.h2}>
            {place.name}
          </Text>
          {canPlaces && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Change the name"
              aria-expanded={open?.what === 'name'}
              onPress={() => {
                setName(place.name);
                start(open?.what === 'name' ? undefined : { what: 'name' });
              }}
              style={({ pressed }) => [styles.pencil, pressed && { opacity: 0.7 }]}
            >
              <LineIcon name="pencil" color={colors.muted} />
            </Pressable>
          )}
        </View>
        <Text style={styles.holds}>
          {[placeDetail(places, place), place.shared && placeMark(binOwner)]
            .filter(Boolean)
            .join(' · ')}
        </Text>

        <View style={styles.part}>
          {open?.what === 'name' && (
            <>
              <Field
                label="New name"
                value={name}
                onChangeText={setName}
                maxLength={60}
                autoFocus
              />
              <Button
                label="Save the name"
                busy={busy}
                onPress={() => {
                  const next = placeNameSchema.safeParse(name);
                  if (!next.success)
                    return setResult({ where: 'top', text: next.error.issues[0]!.message });
                  void run(
                    'top',
                    () => renameOwnPlace(supabase, place.id, next.data),
                    `It is called ${next.data} now.`,
                  );
                }}
              />
              <Button label="Cancel" variant="secondary" onPress={() => start(undefined)} />
            </>
          )}
          {resultAt('top')}
          {(parent || map) && (
            <PlaceCard
              icon={parent ? 'home' : 'map'}
              title={
                parent
                  ? `${parent.name}${level ? `, level\u00a0${level}` : ''}`
                  : 'Where everything is'
              }
              detail={
                parent ? placeLine(places, parent.parent_id) || PLACE_KIND[place.kind] : undefined
              }
              onPress={parent ? () => openPlace(parent.id) : undefined}
            >
              {(map || showMove) && (
                <CardButtons>
                  {map && (
                    <CardButton
                      wide
                      icon="map"
                      label="Map"
                      onPress={() => router.push({ pathname: '/places/map', params: map })}
                    />
                  )}
                  {showMove && (
                    <CardButton
                      wide
                      icon="move"
                      label="Move"
                      says="Move it"
                      onPress={() => start({ what: 'move' })}
                    />
                  )}
                </CardButtons>
              )}
            </PlaceCard>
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
                        'top',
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
          {canThings && (
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                router.push({ pathname: '/places/add-things', params: { id: place.id } })
              }
              style={({ pressed }) => [styles.add, pressed && { opacity: 0.85 }]}
            >
              <LineIcon name="plus" color={colors.white} />
              <Text style={styles.addText}>Add things</Text>
            </Pressable>
          )}
        </View>

        <View style={styles.part}>
          <View style={styles.titleLine}>
            <Text accessibilityRole="header" style={[styles.title, { flex: 1 }]}>
              What is in it
            </Text>
            {movable.length > 1 && !choosing && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Select things"
                onPress={() => {
                  tapped();
                  start(undefined);
                  setChosen(new Set());
                }}
                style={({ pressed }) => [styles.select, pressed && { opacity: 0.7 }]}
              >
                <LineIcon name="select" size={18} />
                <Text style={styles.selectText}>Select</Text>
              </Pressable>
            )}
          </View>
          {resultAt('inside')}
          {nothing && <Body muted>Nothing in it yet.</Body>}
          {!choosing && grid && inside.length > 0 && oneOnRight !== undefined && (
            <ShelfFront
              shelf={place}
              grid={grid}
              places={inside}
              oneOnRight={oneOnRight}
              onOpen={openPlace}
            />
          )}
          <View>
            {/* Only things are chosen: a place in it has a Move of its own. */}
            {(choosing ? [] : inside).map((p) => (
              <LinkRow
                key={p.id}
                flat
                picture={
                  <PlaceTile
                    kind={p.kind}
                    photo={own.placePhoto(p)}
                    things={p.kind === 'shelf' ? [] : own.photosIn(p, 4)}
                  />
                }
                label={p.name}
                detail={[
                  placeDetail(places, p, kindAndLevel(places, p), true),
                  own.binOwners[p.id] && placeMark(own.binOwners[p.id]),
                ]
                  .filter(Boolean)
                  .join(' · ')}
                mark={placeNeedsLabel(p) ? 'No label yet' : undefined}
                onPress={() => openPlace(p.id)}
              />
            ))}
            {here.map((t) => {
              const row = {
                flat: true,
                photo: own.photoOf(t),
                label: itemName(t),
                detail: [
                  ownerMark(own.owners[t.id], !!binOwner),
                  t.to_storage_at && 'On your pickup list',
                ]
                  .filter(Boolean)
                  .join(' · '),
              };
              return choosing ? (
                <CheckRow
                  key={t.id}
                  {...row}
                  on={picked.includes(t)}
                  disabled={!movable.includes(t)}
                  onPress={() => tick([t.id], !picked.includes(t))}
                />
              ) : (
                <LinkRow
                  key={t.id}
                  {...row}
                  onPress={() => router.push({ pathname: '/item/[id]', params: { id: t.id } })}
                />
              );
            })}
            {kinds.length > 0 && open?.what !== 'add' && !choosing && (
              <Pressable
                accessibilityRole="button"
                onPress={() => start({ what: 'add', kind: kinds[0]! })}
                style={({ pressed }) => [styles.more, pressed && { opacity: 0.85 }]}
              >
                <View style={styles.dashed}>
                  <LineIcon name="plus" color={colors.green} />
                </View>
                <Text style={styles.moreText}>Add {anyOf(kinds)}</Text>
              </Pressable>
            )}
          </View>
          {open?.what === 'add' && (
            <>
              {kinds.length > 1 && (
                <View
                  role="group"
                  aria-label="What to add"
                  style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}
                >
                  {kinds.map((kind) => (
                    <Pill
                      key={kind}
                      label={PLACE_KIND[kind]}
                      on={open.kind === kind}
                      onPress={() => start({ what: 'add', kind })}
                    />
                  ))}
                </View>
              )}
              <AddPlace
                key={open.kind}
                kind={open.kind}
                parent={place}
                places={places}
                onCancel={() => start(undefined)}
                onAdded={(_, added) =>
                  void run('inside', async () => undefined, `${added} is added.`)
                }
              />
            </>
          )}
          {leaving.length > 0 && (
            <Body muted>
              {`${count(leaving.length, 'thing')} from here ${leaving.length === 1 ? 'is' : 'are'} booked for a pickup, or on the way to our storage.`}
            </Body>
          )}
          {canPlaces && noRoom && plan && (
            <>
              <Body muted>The free plan has {count(plan.free_rooms, 'area')}.</Body>
              <GetUnlimited owner={own.owner} />
            </>
          )}
        </View>

        <View style={styles.part}>
          <Text accessibilityRole="header" style={styles.title}>
            About it
          </Text>
          {resultAt('about')}
          <PlaceFacts
            place={place}
            canChange={canPlaces}
            open={fact}
            onOpen={(next) => (next === 'whose' ? void openOwner() : start(next && { what: next }))}
            busy={busy}
            onSized={() => run('about', async () => undefined, 'The size is saved.')}
            onScan={scanLabel}
            becomes={becomes}
            onBecome={() =>
              becomes &&
              void run(
                'about',
                () => changeOwnPlaceKind(supabase, place.id, becomes),
                becomes === 'floor'
                  ? `${place.name} is a floor now, with everything in it. It is on top: move it down if it is lower.`
                  : `${place.name} is an area now, with everything in it.`,
              )
            }
            floors={floors}
            onFloor={(up) =>
              void run(
                'about',
                () => moveOwnFloor(supabase, place.id, up),
                `${place.name} is one floor ${up ? 'higher' : 'lower'} now.`,
              )
            }
            team={own.owner === null ? mine.name : current.team}
            isOwner={own.owner === null}
            askShare={open?.what === 'share'}
            onAskShare={() => start({ what: 'share' })}
            onShare={() => share(!place.shared)}
            binOwner={binOwner}
            belongs={open?.what === 'whose' ? open.belongs : canGive ? 'may-ask' : undefined}
            userId={userId}
            onGive={async (to) => {
              await giveBin(supabase, place.id, to);
              await own.reload();
              setOpen(undefined);
              setResult({
                where: 'about',
                text:
                  to.whose === null
                    ? `${place.name} is yours now.`
                    : `${place.name} belongs to ${to.whose} now.`,
                ok: true,
              });
            }}
          />
        </View>

        <View style={{ marginTop: 14 }}>
          {place.kind === 'shelf' && inside.length > 0 && canPlaces && !own.owner && (
            <LinkRow
              flat
              icon="list"
              label={grid ? 'Arrange it on the website' : 'Set its levels on the website'}
              onPress={() => void WebBrowser.openBrowserAsync(`${SITE_URL}/places/map/${place.id}`)}
            />
          )}
          {offers && (
            <LinkRow
              flat
              icon="home"
              label={hosting?.application ? 'Hosting' : 'Offer it as a host'}
              detail={hosting?.application ? undefined : 'Be paid to store other people’s things'}
              onPress={() => router.push({ pathname: '/places/host', params: { place: place.id } })}
            />
          )}
          {resultAt('end')}
          {canPlaces &&
            (open?.what === 'remove' ? (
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
                onYes={() =>
                  void run('end', () => removeOwnPlace(supabase, places, place.id), goBack)
                }
                onNo={() => start(undefined)}
              />
            ) : (
              <DangerLine label="Remove it" onPress={() => start({ what: 'remove' })} />
            ))}
        </View>
      </SlidingPage>
      {movingThings && picked.length > 0 && (
        <MoveSheet
          items={picked}
          toStore={picked.filter((t) => own.owners[t.id]?.can_change ?? canThings)}
          onClose={() => setMovingThings(false)}
          onDone={(text, book) => {
            setMovingThings(false);
            setChosen(undefined);
            void run('top', async () => undefined, text, book);
          }}
        />
      )}
      {addingPhoto && (
        <AddPhotoSheet
          title={photoWords}
          onPick={(source) => void addPhoto(source)}
          onRemove={
            place.photo_path
              ? () =>
                  void run(
                    'top',
                    () => removePlacePhoto(supabase, place.id),
                    'The photo is removed.',
                  )
              : undefined
          }
          onClose={() => setAddingPhoto(false)}
        />
      )}
    </>
  );
}

const useStyles = themedStyles((colors) => ({
  // Over the photo, and back on the way up.
  over: { flexDirection: 'row' },
  round: {
    width: touch.min,
    height: touch.min,
    borderRadius: touch.min / 2,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
  },
  heading: { marginTop: 16, flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  h2: {
    flex: 1,
    // Level with the pencil.
    paddingVertical: (touch.min - 30) / 2,
    fontFamily: type.heading,
    fontSize: 24,
    lineHeight: 30,
    color: colors.ink,
  },
  pencil: {
    width: touch.min,
    height: touch.min,
    marginRight: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  holds: {
    marginTop: -4,
    fontFamily: type.body,
    fontSize: 15,
    lineHeight: 21,
    color: colors.muted,
  },
  part: { marginTop: 20, gap: 12 },
  title: { fontFamily: type.semibold, fontSize: 18, lineHeight: 26, color: colors.ink },
  titleLine: { minHeight: touch.min, flexDirection: 'row', alignItems: 'center', gap: 12 },
  select: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  selectText: { fontFamily: type.semibold, fontSize: 15, lineHeight: 20, color: colors.ink },
  // Stays in view under the list while things are being chosen.
  bar: {
    gap: 4,
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderTopWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  add: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 8,
    borderRadius: 14,
    backgroundColor: colors.green,
  },
  addText: { fontFamily: type.semibold, fontSize: 16, lineHeight: 22, color: colors.white },
  more: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 12 },
  dashed: {
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.muted,
  },
  moreText: {
    flex: 1,
    fontFamily: type.semibold,
    fontSize: 16,
    lineHeight: 22,
    color: colors.green,
  },
}));
