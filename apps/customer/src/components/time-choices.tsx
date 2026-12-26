// The times someone can come to our storage, to pick one of.
import type { CollectionSlot } from '@storage/api';
import { windowLabel } from '@storage/core';
import { radii } from '@storage/ui';
import { Pressable, Text, View } from 'react-native';
import { type } from '@/lib/fonts';
import { themedStyles } from '@/lib/theme';

export function TimeChoices({
  slots,
  timeZone,
  value,
  onChange,
  none,
}: {
  slots: CollectionSlot[];
  timeZone: string;
  value?: string;
  onChange: (id: string) => void;
  /** What to say when there are none. */
  none: string;
}) {
  const styles = useStyles();
  if (slots.length === 0) return <Text style={styles.sub}>{none}</Text>;
  return (
    <View style={{ gap: 8 }} accessibilityRole="radiogroup">
      {slots.map((s) => {
        const full = s.spots_left <= 0;
        const on = value === s.id;
        return (
          <Pressable
            key={s.id}
            accessibilityRole="radio"
            aria-checked={on}
            aria-disabled={full}
            disabled={full}
            onPress={() => onChange(s.id)}
            style={[styles.slot, on && styles.on, full && { opacity: 0.6 }]}
          >
            <Text style={styles.label}>{windowLabel(s, timeZone)}</Text>
            <Text style={styles.sub}>
              {full ? 'Full' : `${s.spots_left} ${s.spots_left === 1 ? 'spot' : 'spots'} left`}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  slot: {
    minHeight: 52,
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.md,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  on: { borderColor: colors.green },
  label: { fontFamily: type.semibold, fontSize: 15, color: colors.ink },
  sub: { fontFamily: type.body, fontSize: 13, lineHeight: 18, color: colors.muted },
}));
