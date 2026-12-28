// Pick one of the places, shown as they are inside each other, or scan the label of one.
import type { PlaceForThing } from '@storage/api';
import { choicesForThing, PLACE_KIND, type OwnPlace, type PlaceChoice } from '@storage/core';

import { Text, View } from 'react-native';
import { LinkRow } from '@/components/link-row';
import { Body } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { themedStyles } from '@/lib/theme';

export function PlaceChoices({
  choices,
  onPick,
}: {
  choices: PlaceChoice[];
  onPick: (place: OwnPlace) => void;
}) {
  const styles = useStyles();
  if (!choices.some((c) => c.allowed))
    return <Body muted>There is no other place it can go yet. Add one first.</Body>;
  return (
    <View style={{ gap: 8 }}>
      {choices.map(({ place, depth, allowed }) =>
        allowed ? (
          <LinkRow
            key={place.id}
            label={place.name}
            detail={PLACE_KIND[place.kind]}
            indent={depth}
            onPress={() => onPick(place)}
          />
        ) : (
          <Text key={place.id} style={[styles.above, { marginLeft: depth * 18 }]}>
            {place.name}
          </Text>
        ),
      )}
    </View>
  );
}

/** Where things at home can go: under whose places those are, when they are not all of one. */
export function PlacesForThing({
  places,
  thing,
  onPick,
}: {
  places: PlaceForThing[];
  thing: { location_id: string | null; oversized: boolean };
  onPick: (place: OwnPlace) => void;
}) {
  const holders = [...new Set(places.map((p) => p.owner_id))];
  if (holders.length === 0) return <PlaceChoices choices={[]} onPick={onPick} />;
  return holders.map((h) => {
    const theirs = places.filter((p) => p.owner_id === h);
    const whose = [...new Set(theirs.map((p) => p.whose ?? 'My places'))].join(', ');
    return (
      <View key={h} style={{ gap: 8 }}>
        {holders.length > 1 && <Body muted>{whose}</Body>}
        <PlaceChoices choices={choicesForThing(theirs, thing)} onPick={onPick} />
      </View>
    );
  });
}

const useStyles = themedStyles((colors) => ({
  above: { paddingVertical: 4, fontFamily: type.semibold, fontSize: 15, color: colors.muted },
}));
