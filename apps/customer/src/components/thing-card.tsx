// A thing in a two-column grid, or on a line of its own: its photo, name and one short line.
import { photosLabel } from '@storage/api';
import { photoColors } from '@storage/ui';
import { memo } from 'react';
import { Pressable, Text, View } from 'react-native';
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
  /** While choosing things: whether this one is chosen. Pressing it then chooses it. */
  chosen?: boolean;
  /** While choosing things: this one cannot be. */
  locked?: boolean;
  /** Opens the photos, from the button on the photo of a card. */
  onPhotos?: (id: string) => void;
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
  a.chosen === b.chosen &&
  a.locked === b.locked &&
  a.onOpen === b.onOpen &&
  a.onPhotos === b.onPhotos;

/** What pressing it does, for screen readers too. */
const pressing = ({ id, chosen, locked, onOpen }: ThingProps) => ({
  accessibilityRole: chosen === undefined ? ('button' as const) : ('checkbox' as const),
  'aria-checked': chosen,
  'aria-disabled': locked,
  disabled: locked,
  onPress: () => onOpen(id),
});

/** Filled when it is chosen. */
function Tick({ on }: { on: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={[styles.tick, on && styles.tickOn]}>
      {on && <LineIcon name="check" size={16} color={colors.white} width={3} />}
    </View>
  );
}

/** Tapping it anywhere opens the thing, but for the button on its photo. */
export const ThingCard = memo(function ThingCard(props: ThingProps) {
  const styles = useStyles();
  const { id, name, meta, note, chip, photo, photoCount = 1, fg, bg, onPhotos } = props;
  const { chosen, locked } = props;
  return (
    <View style={[styles.card, chosen && styles.chosen, locked && styles.locked]}>
      <Pressable
        {...pressing(props)}
        style={({ pressed }) => [{ flex: 1 }, pressed && styles.pressed]}
      >
        <View style={[styles.tile, { backgroundColor: bg }]}>
          <ThingPhoto photo={photo} icon={52} color={fg} />
          {chip && (
            <View style={styles.chip}>
              <Text style={[styles.chipText, { color: fg }]}>{chip}</Text>
            </View>
          )}
          {chosen !== undefined && !locked && (
            <View style={styles.corner}>
              <Tick on={chosen} />
            </View>
          )}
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
      {/* Beside the button that opens the thing, not in it: screen readers skip a button in a button. */}
      {photo && onPhotos && chosen === undefined && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={photosLabel(name, photoCount)}
          onPress={() => onPhotos(id)}
          style={({ pressed }) => [styles.photos, pressed && { opacity: 0.7 }]}
        >
          <View style={styles.photosPill}>
            <LineIcon name="picture" size={16} color={photoColors.text} />
            {photoCount > 1 && (
              <Text style={[styles.chipText, { color: photoColors.text }]}>{photoCount}</Text>
            )}
          </View>
        </Pressable>
      )}
    </View>
  );
}, same);

/** Shows the most on one screen. Its photo is too small for a button of its own. */
export const ThingRow = memo(function ThingRow(props: ThingProps) {
  const colors = useColors();
  const styles = useStyles();
  const { name, meta, note, chip, photo, fg, bg, chosen, locked } = props;
  return (
    <Pressable
      {...pressing(props)}
      style={({ pressed }) => [
        styles.row,
        chosen && styles.chosen,
        locked && styles.locked,
        pressed && styles.pressed,
      ]}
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
      {chosen === undefined ? (
        <LineIcon name="next" size={18} color={colors.muted} />
      ) : (
        !locked && <Tick on={chosen} />
      )}
    </Pressable>
  );
}, same);

/** How high the photo of a card is. */
const TILE = 112;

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
  chosen: { borderColor: colors.ink },
  locked: { opacity: 0.45 },
  tick: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tickOn: { backgroundColor: colors.ink },
  corner: { position: 'absolute', right: 8, bottom: 8 },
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
  tile: { height: TILE, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  chip: {
    position: 'absolute',
    top: 8,
    left: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: colors.white,
  },
  // In the corner of the photo, and larger than it looks, to be easy to tap.
  photos: {
    position: 'absolute',
    top: TILE - 44,
    right: 0,
    height: 44,
    minWidth: 44,
    padding: 8,
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
  },
  photosPill: {
    height: 28,
    minWidth: 28,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: 14,
    backgroundColor: photoColors.back,
  },
  chipText: { fontFamily: type.bold, fontSize: 11 },
  name: { fontFamily: type.semibold, fontSize: 14, lineHeight: 18, color: colors.ink },
  meta: { marginTop: 4, fontFamily: type.body, fontSize: 12, color: colors.muted },
}));
