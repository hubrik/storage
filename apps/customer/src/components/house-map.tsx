// The map of a place with its floors under each other, in 3D or from above. For the map page and the
// Places tab.
import { getSiteMap, type SiteMapPlace } from '@storage/api';
import { hasUsualHeights, onMap, onPlan, wayTo, type OwnPlace } from '@storage/core';
import { router } from 'expo-router';
import { Fragment, useEffect, useState } from 'react';
import { SectionTitle } from '@/components/back-screen';
import { LinkRow } from '@/components/link-row';
import { PlaceMap } from '@/components/place-map';
import { PlaceMap3d } from '@/components/place-map-3d';
import { Body } from '@/components/primitives';
import { supabase } from '@/lib/supabase';

/** The map of the whole place that `id` is in, loaded again each time the places are. */
export function useSiteMap(places: OwnPlace[], id: string | undefined) {
  const siteId = wayTo(places, id ?? null)[0]?.id;
  const [loaded, setLoaded] = useState<{ siteId: string; map: SiteMapPlace[] }>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!siteId) return;
    let gone = false;
    getSiteMap(supabase, siteId)
      .then((map) => {
        if (gone) return;
        setLoaded({ siteId, map });
        setFailed(false);
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
    };
  }, [siteId, places]);
  const map = loaded?.siteId === siteId ? loaded?.map : undefined;
  // What was loaded before stays on screen when the connection goes.
  return { map, failed: failed && !map };
}

export function HouseMap({
  map,
  places,
  id,
  solid,
  highlight,
  onOpen,
}: {
  map: SiteMapPlace[];
  places: OwnPlace[];
  /** The whole place, floor or room to draw. */
  id: string;
  /** In 3D. */
  solid: boolean;
  /** The one to point out. */
  highlight?: string;
  onOpen: (placeId: string) => void;
}) {
  const room = map.find((p) => p.id === id);
  if (!room) return null;
  /** Above each other, the top one first. */
  const floors = map
    .filter((p) => p.parent_id === id && p.kind === 'floor')
    .sort((a, b) => (b.floor ?? 0) - (a.floor ?? 0));
  const spot = highlight ? onMap(places, highlight) : null;
  const drawn = spot?.room.id === id ? spot.drawn.id : undefined;
  const heightOf = (placeId: string) => places.find((p) => p.id === placeId)?.height ?? null;
  const drawing = (of: SiteMapPlace, pointOut: boolean) =>
    solid ? (
      <PlaceMap3d
        map={map}
        places={places}
        room={of}
        highlight={pointOut && drawn ? highlight : undefined}
        onOpen={onOpen}
      />
    ) : (
      <PlaceMap map={map} room={of} highlight={pointOut ? drawn : undefined} onOpen={onOpen} />
    );
  return (
    <>
      {floors.map((f) => (
        <Fragment key={f.id}>
          <LinkRow
            icon="map"
            label={f.name}
            onPress={() => router.push({ pathname: '/places/map', params: { id: f.id } })}
          />
          {drawing(f, false)}
        </Fragment>
      ))}
      {(floors.length === 0 || onPlan(map, id).length > 0) && (
        <>
          {floors.length > 0 && <SectionTitle>Not on a floor</SectionTitle>}
          {drawing(room, true)}
        </>
      )}
      {solid && hasUsualHeights(map, room, heightOf) && (
        <Body muted>
          Shelves and bins without a height are drawn at a usual one. To add it, open one and choose
          Settings.
        </Body>
      )}
    </>
  );
}
