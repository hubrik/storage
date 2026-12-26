// Every place under what it is in, as in the back office: floors, areas, shelves and bins at once.
import {
  levelOf,
  nestedPlaces,
  PLACE_KIND,
  placeNeedsLabel,
  placeSizeText,
  type OwnPlace,
} from '@storage/core';
import { radii, touch } from '@storage/ui';
import { Pressable, Text, View } from 'react-native';
import { type } from '@/lib/fonts';
import { placeDetail } from '@/lib/own-places';
import { themedStyles } from '@/lib/theme';

export function PlaceTree({
  places,
  onOpen,
}: {
  places: OwnPlace[];
  onOpen: (id: string) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.card}>
      {nestedPlaces(places).map(({ place, depth }) => (
        <Pressable
          key={place.id}
          accessibilityRole="button"
          onPress={() => onOpen(place.id)}
          style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}
        >
          {/* A line down from each place it is in. */}
          {Array.from({ length: depth }, (_, i) => (
            <View key={i} style={styles.line} />
          ))}
          <View style={styles.words}>
            <Text style={styles.kind}>{whatItIs(places, place)}</Text>
            <Text style={styles.name}>{place.name}</Text>
            {placeNeedsLabel(place) && <Text style={styles.mark}>Needs a label</Text>}
          </View>
          <Text style={styles.count}>{placeDetail(places, place)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** "Bin · level 2 · 24 × 18 × 12 in" */
function whatItIs(places: OwnPlace[], place: OwnPlace) {
  const level = levelOf(places, place);
  return [PLACE_KIND[place.kind], level && `level ${level}`, placeSizeText(place.kind, place)]
    .filter(Boolean)
    .join(' · ');
}

const useStyles = themedStyles((colors) => ({
  card: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  row: { minHeight: touch.min, flexDirection: 'row', alignItems: 'center' },
  line: {
    alignSelf: 'stretch',
    width: 14,
    marginLeft: 4,
    borderLeftWidth: 1,
    borderColor: colors.border,
  },
  words: { flex: 1, minWidth: 0, paddingVertical: 4 },
  kind: { fontFamily: type.semibold, fontSize: 12, lineHeight: 16, color: colors.muted },
  name: { fontFamily: type.semibold, fontSize: 16, lineHeight: 21, color: colors.ink },
  mark: { fontFamily: type.semibold, fontSize: 13, lineHeight: 18, color: colors.saleOrange },
  count: {
    marginLeft: 10,
    fontFamily: type.body,
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
  },
}));
