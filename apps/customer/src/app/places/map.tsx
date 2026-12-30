// The map of a place, floor or room, in 3D or seen from above. It is arranged on the website.
import { onMap } from '@storage/core';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { BackScreen } from '@/components/back-screen';
import { HouseMap, useSiteMap } from '@/components/house-map';
import { MapViews, type MapView } from '@/components/map-views';
import { Body, Button } from '@/components/primitives';
import { SITE_URL, useOwnPlaces } from '@/lib/own-places';

export default function MapScreen() {
  /** `place` is the one to point out: they came from its page. */
  const { id, place: placeId } = useLocalSearchParams<{ id: string; place?: string }>();
  const navigation = useNavigation();
  const own = useOwnPlaces();
  const { map, failed } = useSiteMap(own.places, id);
  const [view, setView] = useState<MapView>('3d');
  const solid = view === '3d';

  const room = map?.find((p) => p.id === id);
  const place = own.places.find((p) => p.id === placeId);
  const spot = place && onMap(own.places, place.id);
  const drawn = spot?.room.id === id ? spot.drawn : undefined;
  const pointedOut =
    place &&
    drawn &&
    (drawn === place
      ? `${place.name} is highlighted.`
      : solid
        ? `${place.name} is highlighted, on ${drawn.name}.`
        : `${place.name} is on ${drawn.name}, which is highlighted.`);
  const note = [
    solid
      ? 'Tap anything to see what is in it.'
      : 'Seen from above. Tap anything to see what is in it.',
    room?.width === null && 'This is a sketch until you arrange it on the website.',
  ];
  const open = (to: string) => {
    const page = { pathname: '/places/[id]', params: { id: to } } as const;
    // Back to the page they came from, not a second one on top of it.
    const from = navigation.getState()?.routes.at(-2);
    const cameFrom =
      from?.name === 'places/[id]' && (from.params as { id?: string } | undefined)?.id;
    if (to === placeId || to === cameFrom) router.dismissTo(page);
    else router.push(page);
  };
  return (
    <BackScreen
      title={room ? `Map of ${room.name}` : 'Map'}
      link={room && { icon: 'home', label: `Open ${room.name}`, onPress: () => open(room.id) }}
      detail={[pointedOut, ...note].filter(Boolean).join(' ')}
      loading={!room && !failed}
      problem={failed ? 'Could not load the map. Check your connection.' : own.problem}
    >
      {map && room && <MapViews view={view} onChange={setView} />}
      {map && room && (
        <HouseMap
          map={map}
          places={own.places}
          id={id}
          solid={solid}
          highlight={placeId}
          onOpen={open}
        />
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
