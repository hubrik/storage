// What are we picking up? Tap a kind of thing, then say how many.
import { countOf, PICKUP_CHOICES, type PickupChoice, type PickupThing } from '@storage/core';
import { radii, touch } from '@storage/ui';
import { Pressable, Text, View } from 'react-native';
import { type } from '@/lib/fonts';
import { LineIcon } from './line-icon';
import { themedStyles, useColors } from '@/lib/theme';

export function PickupChoices({
  things,
  full,
  onMore,
  onFewer,
}: {
  things: readonly PickupThing[];
  /** No room for another thing on this pickup. */
  full: boolean;
  onMore: (choice: PickupChoice) => void;
  onFewer: (choice: PickupChoice) => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.grid}>
      {PICKUP_CHOICES.map((choice) => {
        const count = countOf(things, choice);
        if (count === 0)
          return (
            <Pressable
              key={choice.title}
              accessibilityRole="button"
              accessibilityLabel={`Add ${choice.label}`}
              accessibilityState={{ disabled: full }}
              disabled={full}
              onPress={() => onMore(choice)}
              style={[styles.tile, full && { opacity: 0.6 }]}
            >
              <Text style={styles.label}>{choice.label}</Text>
              <LineIcon name="plus" color={colors.muted} />
            </Pressable>
          );
        return (
          <View key={choice.title} style={[styles.tile, styles.tileOn]}>
            <Text style={styles.label}>{choice.label}</Text>
            <View style={styles.stepper}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`One fewer: ${choice.label}`}
                onPress={() => onFewer(choice)}
                style={styles.step}
              >
                <LineIcon name="minus" color={colors.green} />
              </Pressable>
              <Text
                accessibilityLabel={`${choice.label}: ${count}`}
                aria-live="polite"
                style={styles.count}
              >
                {count}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`One more: ${choice.label}`}
                accessibilityState={{ disabled: full }}
                disabled={full}
                onPress={() => onMore(choice)}
                style={[styles.step, full && { opacity: 0.6 }]}
              >
                <LineIcon name="plus" color={colors.green} />
              </Pressable>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // Two to a row, and the same height either way, so nothing moves under the finger.
  tile: {
    flexBasis: '45%',
    flexGrow: 1,
    minHeight: 104,
    padding: 10,
    justifyContent: 'space-between',
    alignItems: 'center',
    borderRadius: radii.md,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  tileOn: { borderColor: colors.green, backgroundColor: colors.greenWash },
  label: {
    fontFamily: type.semibold,
    fontSize: 15,
    lineHeight: 19,
    textAlign: 'center',
    color: colors.ink,
  },
  stepper: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  step: {
    width: touch.min,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.borderField,
    backgroundColor: colors.white,
  },
  count: { fontFamily: type.bold, fontSize: 20, color: colors.ink },
}));
