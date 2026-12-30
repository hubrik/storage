// The map right on the Places tab. With more than one place, they choose which.
import { thingsInside, type OwnPlace } from '@storage/core';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { HouseMap, useSiteMap } from '@/components/house-map';
import { MapViews, type MapView } from '@/components/map-views';
import { Body, Outcome } from '@/components/primitives';
import { Pill } from '@/components/shop-filters';
import { useColors } from '@/lib/theme';

export function PlacesMap({
  choices,
  places,
  onOpen,
}: {
  /** What there is a map of. At least one. */
  choices: OwnPlace[];
  /** Everything in them. */
  places: OwnPlace[];
  onOpen: (id: string) => void;
}) {
  const colors = useColors();
  const [chosen, setChosen] = useState<string>();
  const [view, setView] = useState<MapView>('3d');
  // The fullest one first: most likely their home.
  const [fullest] = [...choices].sort(
    (a, b) => thingsInside(places, b.id) - thingsInside(places, a.id),
  );
  const place = choices.find((p) => p.id === chosen) ?? fullest;
  const { map, failed } = useSiteMap(places, place?.id);
  if (!place) return null;
  return (
    <>
      {choices.length > 1 && (
        <View
          role="group"
          aria-label="Which place"
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}
        >
          {choices.map((p) => (
            <Pill key={p.id} label={p.name} on={p === place} onPress={() => setChosen(p.id)} />
          ))}
        </View>
      )}
      <MapViews view={view} onChange={setView} />
      <Body muted>Tap anything to see what is in it.</Body>
      {map ? (
        <HouseMap
          key={place.id}
          map={map}
          places={places}
          id={place.id}
          solid={view === '3d'}
          onOpen={onOpen}
        />
      ) : failed ? (
        <Outcome text="Could not load the map. Check your connection." />
      ) : (
        <ActivityIndicator color={colors.green} />
      )}
    </>
  );
}
