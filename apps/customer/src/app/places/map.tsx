// The map of a place, floor or room, seen from above. It is drawn on the website.
import { getSiteMap, type SiteMapPlace } from '@storage/api';
import { onMap, onPlan, wayTo } from '@storage/core';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Fragment, useEffect, useState } from 'react';
import { BackScreen, SectionTitle } from '@/components/back-screen';
import { LinkRow } from '@/components/link-row';
import { PlaceMap } from '@/components/place-map';
import { Body, Button } from '@/components/primitives';
import { SITE_URL, useOwnPlaces } from '@/lib/own-places';
import { supabase } from '@/lib/supabase';

export default function MapScreen() {
  /** `place` is the one to point out: they came from its page. */
  const { id, place: placeId } = useLocalSearchParams<{ id: string; place?: string }>();
  const own = useOwnPlaces();
  const siteId = wayTo(own.places, id)[0]?.id;
  const [map, setMap] = useState<SiteMapPlace[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!siteId) return;
    getSiteMap(supabase, siteId)
      .then(setMap)
      .catch(() => setFailed(true));
  }, [siteId]);

  const room = map?.find((p) => p.id === id);
  /** Above each other, the top one first. */
  const floors = (map ?? [])
    .filter((p) => p.parent_id === id && p.kind === 'floor')
    .sort((a, b) => (b.floor ?? 0) - (a.floor ?? 0));
  const place = own.places.find((p) => p.id === placeId);
  const spot = place && onMap(own.places, place.id);
  const drawn = spot?.room.id === id ? spot.drawn : undefined;
  const pointedOut =
    place &&
    drawn &&
    (drawn === place
      ? `${place.name} is highlighted.`
      : `${place.name} is on ${drawn.name}, which is highlighted.`);
  const open = (to: string) => {
    const page = { pathname: '/places/[id]', params: { id: to } } as const;
    // Back to the page they came from, not a second one on top of it.
    if (to === placeId) router.dismissTo(page);
    else router.push(page);
  };
  return (
    <BackScreen
      title={room ? `Map of ${room.name}` : 'Map'}
      detail={[
        pointedOut,
        room && room.width === null
          ? 'Seen from above. This is a sketch until you arrange it on the website.'
          : 'Seen from above. Tap anything to see what is in it.',
      ]
        .filter(Boolean)
        .join(' ')}
      loading={!room && !failed}
      problem={failed ? 'Could not load the map. Check your connection.' : own.problem}
    >
      {map &&
        floors.map((f) => (
          <Fragment key={f.id}>
            <LinkRow
              icon="map"
              label={f.name}
              onPress={() => router.push({ pathname: '/places/map', params: { id: f.id } })}
            />
            <PlaceMap map={map} room={f} onOpen={open} />
          </Fragment>
        ))}
      {map && room && (floors.length === 0 || onPlan(map, room.id).length > 0) && (
        <>
          {floors.length > 0 && <SectionTitle>Not on a floor</SectionTitle>}
          <PlaceMap map={map} room={room} highlight={drawn?.id} onOpen={open} />
        </>
      )}
      {!own.owner && own.places.some((p) => p.id === id && own.canChange(p)) && (
        <>
          <Button
            label="Arrange it on the website"
            variant="secondary"
            onPress={() => void WebBrowser.openBrowserAsync(`${SITE_URL}/places/map/${id}`)}
          />
          <Body muted>
            Easiest on a computer, at {SITE_URL.replace(/^https?:\/\//, '')}/places.
          </Body>
        </>
      )}
    </BackScreen>
  );
}
