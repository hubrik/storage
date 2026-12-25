// Pick one of the places, shown as they are inside each other, or scan the label of one.
import { PLACE_KIND, type OwnPlace, type PlaceChoice } from '@storage/core';
import { colors } from '@storage/ui';
import { StyleSheet, Text, View } from 'react-native';
import { LinkRow } from '@/components/link-row';
import { Body } from '@/components/primitives';
import { type } from '@/lib/fonts';

export function PlaceChoices({
  choices,
  onPick,
}: {
  choices: PlaceChoice[];
  onPick: (place: OwnPlace) => void;
}) {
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

const styles = StyleSheet.create({
  above: { paddingVertical: 4, fontFamily: type.semibold, fontSize: 15, color: colors.muted },
});
