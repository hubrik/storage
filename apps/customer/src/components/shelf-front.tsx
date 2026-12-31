// A shelf as seen from the middle of the room, with the top level at the top. Tapping a bin opens it, or a
// tap on a free place chooses that for the bin that is being moved.
import {
  slotsAsSeen,
  thingsInside,
  type OwnPlace,
  type ShelfGrid,
  type ShelfPlace,
} from '@storage/core';
import { radii, touch } from '@storage/ui';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { type } from '@/lib/fonts';
import { placeDetail } from '@/lib/own-places';
import { themedStyles } from '@/lib/theme';

export function ShelfFront({
  shelf,
  grid,
  places,
  oneOnRight,
  onOpen,
  onPick,
  now,
}: {
  shelf: OwnPlace;
  grid: ShelfGrid;
  places: OwnPlace[];
  /** From `slotOneOnRight`. */
  oneOnRight: boolean;
  onOpen?: (id: string) => void;
  onPick?: (to: ShelfPlace) => void;
  /** Where the bin that is being moved is on this shelf now. */
  now?: ShelfPlace & { name: string };
}) {
  const styles = useStyles();
  const binAt = (level: number, slot: number) =>
    places.find((p) => grid.places[p.id]?.level === level && grid.places[p.id]?.slot === slot);
  const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
  return (
    <ScrollView
      horizontal
      style={styles.card}
      contentContainerStyle={{ flexGrow: 1, padding: 12 }}
      accessibilityLabel={`${shelf.name} from the front`}
    >
      <View style={{ flex: 1 }}>
        {upTo(grid.levels)
          .reverse()
          .map((level) => (
            <View key={level} style={styles.level}>
              <Text style={styles.number}>Level {level}</Text>
              {slotsAsSeen(grid.slots, oneOnRight).map((slot, i) => {
                const bin = binAt(level, slot);
                const isNow = now?.level === level && now.slot === slot;
                return (
                  <View key={slot} style={styles.slot}>
                    {bin && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${bin.name}, level ${level}, ${placeDetail(places, bin)}`}
                        disabled={!onOpen}
                        onPress={() => onOpen?.(bin.id)}
                        style={({ pressed }) => [
                          styles.bin,
                          thingsInside(places, bin.id) > 0 && styles.full,
                          pressed && { opacity: 0.7 },
                        ]}
                      >
                        <Text numberOfLines={2} style={styles.name}>
                          {bin.name}
                        </Text>
                      </Pressable>
                    )}
                    {isNow && (
                      <View style={[styles.bin, styles.now]}>
                        <Text numberOfLines={2} style={styles.name}>
                          {now.name}
                        </Text>
                      </View>
                    )}
                    {!bin && !isNow && onPick && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Here: free place on level ${level}, number ${i + 1} from the left`}
                        onPress={() => onPick({ level, slot })}
                        style={({ pressed }) => [
                          styles.bin,
                          styles.free,
                          pressed && { opacity: 0.7 },
                        ]}
                      >
                        <Text style={styles.freeText}>Here</Text>
                      </Pressable>
                    )}
                  </View>
                );
              })}
            </View>
          ))}
      </View>
    </ScrollView>
  );
}

const useStyles = themedStyles((colors) => ({
  card: {
    flexGrow: 0,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  level: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
    paddingTop: 8,
    // The board the bins stand on.
    borderBottomWidth: 4,
    borderColor: colors.ink,
  },
  number: {
    width: 52,
    alignSelf: 'center',
    fontFamily: type.semibold,
    fontSize: 12,
    lineHeight: 16,
    color: colors.muted,
  },
  slot: { flex: 1, minWidth: 64 },
  bin: {
    minHeight: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderTopLeftRadius: radii.sm,
    borderTopRightRadius: radii.sm,
    borderColor: colors.muted,
    backgroundColor: colors.white,
  },
  full: { borderStyle: 'solid', borderColor: colors.greenDark, backgroundColor: colors.greenTint },
  now: { borderStyle: 'solid', borderWidth: 2, borderColor: colors.ink },
  free: { borderColor: colors.green },
  freeText: { fontFamily: type.semibold, fontSize: 13, lineHeight: 16, color: colors.green },
  name: {
    textAlign: 'center',
    fontFamily: type.semibold,
    fontSize: 13,
    lineHeight: 16,
    color: colors.ink,
  },
}));
