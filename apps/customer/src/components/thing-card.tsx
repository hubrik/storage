// A thing in a two-column grid, or on a line of its own: its photo, name and one short line.
import { colors } from '@storage/ui';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LineIcon } from '@/components/line-icon';
import { ThingPhoto, type Photo } from '@/components/thing-photo';
import { type } from '@/lib/fonts';

export type ThingProps = {
  id: string;
  name: string;
  meta: string;
  note?: string;
  chip?: string;
  photo?: Photo;
  fg: string;
  bg: string;
  /** The same function for every card, so that a card is not drawn again for it. */
  onOpen: (id: string) => void;
};

/** With photos loading in, only the cards that change are drawn again. */
const same = (a: ThingProps, b: ThingProps) =>
  a.id === b.id &&
  a.name === b.name &&
  a.meta === b.meta &&
  a.note === b.note &&
  a.chip === b.chip &&
  a.photo?.url === b.photo?.url &&
  a.fg === b.fg &&
  a.onOpen === b.onOpen;

export const ThingCard = memo(function ThingCard(props: ThingProps) {
  const { name, meta, note, chip, photo, fg, bg } = props;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => props.onOpen(props.id)}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={[styles.tile, { backgroundColor: bg }]}>
        <ThingPhoto photo={photo} icon={52} color={fg} />
        {chip && <Text style={[styles.chip, { color: fg }]}>{chip}</Text>}
      </View>
      <View style={{ padding: 12, paddingTop: 10 }}>
        <Text style={styles.name} numberOfLines={2}>
          {name}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {meta}
        </Text>
        {note && (
          <Text style={styles.meta} numberOfLines={1}>
            {note}
          </Text>
        )}
      </View>
    </Pressable>
  );
}, same);

/** Shows the most on one screen. */
export const ThingRow = memo(function ThingRow(props: ThingProps) {
  const { name, meta, note, chip, photo, fg, bg } = props;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => props.onOpen(props.id)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={[styles.rowTile, { backgroundColor: bg }]}>
        <ThingPhoto photo={photo} icon={28} color={fg} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        {chip && <Text style={[styles.rowChip, { color: fg }]}>{chip}</Text>}
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        <Text style={[styles.meta, { marginTop: 1 }]} numberOfLines={1}>
          {note ? `${meta} · ${note}` : meta}
        </Text>
      </View>
      <LineIcon name="next" size={18} color={colors.muted} />
    </Pressable>
  );
}, same);

const styles = StyleSheet.create({
  card: {
    flex: 1,
    maxWidth: '50%',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.white,
    overflow: 'hidden',
  },
  pressed: { opacity: 0.9, transform: [{ scale: 0.98 }] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 8,
    paddingRight: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.white,
  },
  rowTile: {
    width: 60,
    height: 60,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  rowChip: { fontFamily: type.bold, fontSize: 11, lineHeight: 15 },
  tile: { height: 112, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  chip: {
    position: 'absolute',
    top: 8,
    left: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    overflow: 'hidden',
    fontFamily: type.bold,
    fontSize: 11,
    backgroundColor: colors.white,
  },
  name: { fontFamily: type.semibold, fontSize: 14, lineHeight: 18, color: colors.ink },
  meta: { marginTop: 4, fontFamily: type.body, fontSize: 12, color: colors.muted },
});
