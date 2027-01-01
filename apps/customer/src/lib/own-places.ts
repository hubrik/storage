// The places of whoever is chosen, and the things in them, loaded again when the screen comes into view.
import {
  ActionError,
  getHomePlan,
  listBinOwners,
  listItemsAtHome,
  listMyItems,
  listOwnPlaces,
  listPhoto,
  mayChangeOwnPlaces,
  placePhotoUrls,
  whoseThings,
  type BinOwner,
  type MyItem,
  type WhoseInList,
} from '@storage/api';
import {
  count,
  placeNeedsLabel,
  thingNeedsPlace,
  thingsInside,
  placesInLine,
  withInside,
  type HomePlan,
  type MapKind,
  type OwnPlace,
} from '@storage/core';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { plainError } from './plain-error';
import { linksTo } from './stuff';
import { supabase } from './supabase';
import { useTeams } from './teams';

/** Where labels are printed and maps are drawn. */
export const SITE_URL = process.env.EXPO_PUBLIC_SITE_URL || 'https://stor.ist';

/**
 * Whether this person's places are switched on. Of someone else's account that cannot be read, so it is
 * taken to be: the database checks when something is added or changed.
 */
export const placesOn = async (ownerId: string, isMine: boolean): Promise<boolean> =>
  isMine ? mayChangeOwnPlaces(supabase, ownerId) : true;

type Loaded = {
  for: string;
  places: OwnPlace[];
  /** The bins in a shared space that belong to one person, by their id. */
  binOwners: Record<string, BinOwner>;
  /** Everything in them, whoever it belongs to. */
  things: MyItem[];
  /** Whose each of those is, by its id. */
  owners: Record<string, WhoseInList>;
  /** Booked for a pickup or on its way to us, and gone from its place. */
  leaving: MyItem[];
  /** At home, but in no place. */
  nowhere: MyItem[];
  /** It is switched on for the owner. */
  on: boolean;
  plan: HomePlan;
};

/** Of whoever is chosen. */
export function useOwnPlaces() {
  const { ownerId, name, team, shared, canManage, everything } = useTeams().current;
  const [loaded, setLoaded] = useState<Loaded>();
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string>();

  const reload = useCallback(async () => {
    if (!ownerId) return;
    try {
      const [places, binOwners, things, items, on, plan] = await Promise.all([
        listOwnPlaces(supabase, ownerId),
        listBinOwners(supabase, ownerId),
        listItemsAtHome(supabase, ownerId),
        listMyItems(supabase, ownerId),
        placesOn(ownerId, name === null),
        getHomePlan(supabase, ownerId),
      ]);
      const owners = await whoseThings(
        supabase,
        things.map((t) => t.id),
      );
      const leaving = items.filter((i) => i.home_location_id);
      const nowhere = items.filter((i) => i.in_own_place && !i.location && !i.own_sale);
      setLoaded({ for: ownerId, places, binOwners, things, owners, leaving, nowhere, on, plan });
      setProblem(undefined);
      const [ofThings, ofPlaces] = await Promise.all([
        linksTo([...things, ...nowhere].flatMap((i) => listPhoto(i) ?? [])),
        linksTo(
          places.flatMap((p) => p.photo_path ?? []),
          placePhotoUrls,
        ),
      ]);
      setPhotos({ ...ofThings, ...ofPlaces });
    } catch {
      setProblem('Could not load the places. Check your connection.');
    }
  }, [ownerId, name]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const photoOf = (item: MyItem) => {
    const path = listPhoto(item);
    const url = path && photos[path];
    return url ? { url, path } : null;
  };
  const mine = loaded?.for === ownerId ? loaded : undefined;
  const places = mine?.places ?? [];
  const things = mine?.things ?? [];
  const canThings = !!mine?.on && canManage;
  // The team's and someone's own are told apart in lists. Everything else needs to know them all, such
  // as what a room of their own in a shared home is in.
  const listed = <T extends { shared: boolean }>(all: T[]) =>
    shared === undefined ? all : all.filter((p) => p.shared === shared);
  // In the places of the list. Someone else's in there is theirs to put away.
  const changeable = things.filter(
    (t) => mine?.owners[t.id]?.can_change && listed(places).some((p) => p.id === t.location?.id),
  );
  return {
    ownerId,
    /** Whose they are. Null for their own. */
    owner: name,
    /** The name of the team, when these are the team's. */
    team,
    shared,
    places,
    /** Those of the chosen list only. */
    listed: listed(places),
    things,
    owners: mine?.owners ?? {},
    binOwners: mine?.binOwners ?? {},
    leaving: mine?.leaving ?? [],
    photoOf,
    /** Of a room, shelf or bin. Undefined when it has none. */
    placePhoto: (place: OwnPlace) => {
      const path = place.photo_path;
      const url = path && photos[path];
      return url ? { url, path } : undefined;
    },
    /** Of the things in it, for a place without a photo of its own. What is straight in it comes first. */
    photosIn: (place: OwnPlace, most: number) => {
      const inside = withInside(places, place.id).map((p) => p.id);
      return things
        .filter((t) => t.location && inside.includes(t.location.id) && listPhoto(t))
        .sort((a, b) => Number(b.location?.id === place.id) - Number(a.location?.id === place.id))
        .slice(0, most)
        .map(photoOf);
    },
    /** Add, move and take off things. */
    canThings,
    /** Add a whole place, and change every place in the list. */
    canPlaces: canThings && (everything || !!shared),
    /** Rename, move and remove this one, and add to it. */
    canChange: (place: OwnPlace) => canThings && (everything || place.shared),
    /** What is free and how much of it is used. Unknown until it is loaded. */
    plan: mine?.plan,
    /** What is left to do: places to label, and things to put in a place. */
    toDo: {
      labels: listed(places).filter(placeNeedsLabel),
      things: [...(canThings ? listed(mine?.nowhere ?? []) : []), ...changeable].filter(
        thingNeedsPlace,
      ),
    },
    /** Things that can have a label of their own. What is in a bin is found by the label of the bin. */
    labelable: changeable.filter(
      (t) => t.location && t.location.kind !== 'bin' && t.location.kind !== 'spot',
    ),
    loading: !mine,
    // What was loaded before stays on screen when the connection goes.
    problem: mine ? undefined : problem,
    reload,
  };
}

/** "Area · 12 things". With `inside`, also the places in it: "Locker · 4 bins · 11 things". */
export function placeDetail(
  places: OwnPlace[],
  place: OwnPlace,
  kindWord?: string,
  inside = false,
): string {
  const n = thingsInside(places, place.id);
  const has = inside ? placesInLine(places, place.id) : '';
  return [kindWord, has, n > 0 ? count(n, 'thing') : !has && 'Empty'].filter(Boolean).join(' · ');
}

export type LabelTarget = { kind: 'bin' | 'shelf' | 'spot' | 'room' | 'item'; id: string };
/** What the label of a place is on. A whole place, a floor and an area count as the same. */
export const labelKind = (kind: MapKind): LabelTarget['kind'] =>
  kind === 'bin' || kind === 'shelf' || kind === 'spot' ? kind : 'room';

/** What went wrong with a label, for someone who has never heard of a label being "bound". */
export function labelError(e: unknown): string {
  if (e instanceof ActionError && e.code === '23505')
    return 'That label is already on something else. Use another one.';
  return plainError(e);
}

/** Whether whoever is chosen has places of their own, or may add them. For links to them. */
export function useHasOwnPlaces(): boolean {
  const { ownerId, name, canManage } = useTeams().current;
  const [has, setHas] = useState<string>();
  useEffect(() => {
    if (!ownerId) return;
    let gone = false;
    Promise.all([placesOn(ownerId, name === null), listOwnPlaces(supabase, ownerId)])
      .then(([on, places]) => {
        if (!gone && ((on && canManage) || places.length > 0)) setHas(ownerId);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [ownerId, name, canManage]);
  return !!ownerId && has === ownerId;
}
