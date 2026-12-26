// A thing in a two-column grid, or on a line of its own: its photo, name and one short line.
import { photosLabel } from '@storage/api';

import { photoColors } from '@storage/ui';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LineIcon } from '@/components/line-icon';
import { ThingPhoto, type Photo } from '@/components/thing-photo';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

export type ThingProps = {
  id: string;
  name: string;
  meta: string;
  note?: string;
  chip?: string;
  photo?: Photo;
  /** How many photos there are to look at. */
  photoCount?: number;
  fg: string;
  bg: string;
  /** The same function for every card, so that a card is not drawn again for it. */
  onOpen: (id: string) => void;
  /** Opens the photos, when there are any. */
  onPhotos: (id: string) => void;
};

/** With photos loading in, only the cards that change are drawn again. */
const same = (a: ThingProps, b: ThingProps) =>
  a.id === b.id &&
  a.name === b.name &&
  a.meta === b.meta &&
  a.note === b.note &&
  a.chip === b.chip &&
  a.photo?.url === b.photo?.url &&
  a.photoCount === b.photoCount &&
  a.fg === b.fg &&
  a.onOpen === b.onOpen &&
  a.onPhotos === b.onPhotos;

/** The photo, which opens all of them. Without one it is part of the button that opens the thing. */
function PhotoButton({
  props: { id, name, photo, photoCount = 1, icon, fg, onPhotos },
}: {
  props: ThingProps & { icon: number };
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={photosLabel(name, photoCount)}
      onPress={() => onPhotos(id)}
      style={({ pressed }) => [styles.fill, pressed && { opacity: 0.85 }]}
    >
      <ThingPhoto photo={photo} icon={icon} color={fg} />
    </Pressable>
  );
}

export const ThingCard = memo(function ThingCard(props: ThingProps) {
  const styles = useStyles();
  const { name, meta, note, chip, photo, photoCount = 1, fg, bg } = props;
  const tile = (
    <View style={[styles.tile, { backgroundColor: bg }]}>
      {photo ? <PhotoButton props={{ ...props, icon: 52 }} /> : <ThingPhoto icon={52} color={fg} />}
      {chip && (
        <View style={[styles.chip, styles.status]}>
          <Text style={[styles.chipText, { color: fg }]}>{chip}</Text>
        </View>
      )}
      {photo && photoCount > 1 && (
        <View aria-hidden style={[styles.chip, styles.count]}>
          <Text style={[styles.chipText, { color: photoColors.text }]}>{photoCount} photos</Text>
        </View>
      )}
    </View>
  );
  return (
    <View style={styles.card}>
      {photo && tile}
      <Pressable
        accessibilityRole="button"
        onPress={() => props.onOpen(props.id)}
        style={({ pressed }) => [{ flex: 1 }, pressed && styles.pressed]}
      >
        {!photo && tile}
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
    </View>
  );
}, same);

/** Shows the most on one screen. */
export const ThingRow = memo(function ThingRow(props: ThingProps) {
  const colors = useColors();
  const styles = useStyles();
  const { name, meta, note, chip, photo, fg, bg } = props;
  const tile = (
    <View style={[styles.rowTile, { backgroundColor: bg }]}>
      {photo ? <PhotoButton props={{ ...props, icon: 28 }} /> : <ThingPhoto icon={28} color={fg} />}
    </View>
  );
  return (
    <View style={styles.row}>
      {photo && tile}
      <Pressable
        accessibilityRole="button"
        onPress={() => props.onOpen(props.id)}
        style={({ pressed }) => [styles.rowBody, pressed && styles.pressed]}
      >
        {!photo && tile}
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
    </View>
  );
}, same);

const useStyles = themedStyles((colors) => ({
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
  fill: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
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
  rowBody: {
    flex: 1,
    minWidth: 0,
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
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
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: colors.white,
    // Tapping it is tapping the photo.
    pointerEvents: 'none',
  },
  status: { top: 8, left: 8 },
  count: { right: 8, bottom: 8, backgroundColor: photoColors.back },
  chipText: { fontFamily: type.bold, fontSize: 11 },
  name: { fontFamily: type.semibold, fontSize: 14, lineHeight: 18, color: colors.ink },
  meta: { marginTop: 4, fontFamily: type.body, fontSize: 12, color: colors.muted },
}));
