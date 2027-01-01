// What a place looks like: its own photo, or else the things in it, large on its page and small in a list.
import type { MapKind } from '@storage/core';
import { Pressable, Text, View } from 'react-native';
import { LineIcon, type LineIconName } from '@/components/line-icon';
import { ThingPhoto, type Photo } from '@/components/thing-photo';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

export const PLACE_ICON: Record<MapKind, LineIconName> = {
  site: 'home',
  floor: 'floor',
  locker: 'door',
  shelf: 'locker',
  bin: 'box',
  spot: 'box',
};

/** Null is a photo whose link is on its way. */
type Photos = (Photo | null)[];

/** At the top of its page, from edge to edge. */
export function PlacePicture({
  name,
  photo,
  things,
  onLook,
  onAdd,
  busy,
}: {
  name: string;
  /** Undefined when it has none. */
  photo?: Photo | null;
  /** Up to three of the things in it. */
  things: Photos;
  /** Its own photo over the whole screen. */
  onLook: () => void;
  /** Left out when they may not. */
  onAdd?: () => void;
  busy: boolean;
}) {
  const colors = useColors();
  const styles = useStyles();
  if (photo !== undefined)
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Photo of ${name}`}
        disabled={!photo}
        onPress={onLook}
        style={styles.picture}
      >
        <ThingPhoto photo={photo ?? undefined} icon={56} color={colors.storedBlue} />
      </Pressable>
    );
  const [first, ...rest] = things;
  if (first === undefined)
    return (
      <View style={[styles.picture, styles.none]}>
        {onAdd ? (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={onAdd}
            style={({ pressed }) => [styles.add, pressed && { opacity: 0.85 }]}
          >
            <LineIcon name="camera" size={28} color={colors.green} />
            <Text style={styles.addText}>Add a photo</Text>
          </Pressable>
        ) : (
          <ThingPhoto icon={56} color={colors.storedBlue} />
        )}
      </View>
    );
  // The things are listed by name further down.
  return (
    <View aria-hidden style={[styles.picture, styles.row]}>
      <View style={[styles.cell, { flex: 1.56 }]}>
        <ThingPhoto photo={first ?? undefined} icon={56} color={colors.storedBlue} />
      </View>
      {rest.length > 0 && (
        <View style={{ flex: 1, gap: 2 }}>
          {rest.slice(0, 2).map((p, i) => (
            <View key={i} style={styles.cell}>
              <ThingPhoto photo={p ?? undefined} icon={32} color={colors.storedBlue} />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

/** In a list. */
export function PlaceTile({
  kind,
  photo,
  things = [],
}: {
  kind: MapKind;
  photo?: Photo;
  /** Up to four of the things in it. */
  things?: Photos;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View aria-hidden style={styles.tile}>
      {photo || things.length === 1 ? (
        <ThingPhoto photo={photo ?? things[0] ?? undefined} icon={24} color={colors.storedBlue} />
      ) : things.length > 1 ? (
        (things.length === 2 ? [0, 1] : [0, 1, 2, 3]).map((i) => (
          <View key={i} style={[styles.quarter, things.length === 2 && { height: 52 }]}>
            {things[i] && <ThingPhoto photo={things[i]} icon={14} color={colors.storedBlue} />}
          </View>
        ))
      ) : (
        <LineIcon name={PLACE_ICON[kind]} size={22} color={colors.green} />
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  picture: { height: 276, overflow: 'hidden', backgroundColor: colors.storedTint },
  none: { height: 180, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', gap: 2, backgroundColor: colors.white },
  cell: { flex: 1, overflow: 'hidden', backgroundColor: colors.storedTint },
  add: {
    minHeight: 92,
    minWidth: 150,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 18,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  addText: { fontFamily: type.semibold, fontSize: 16, lineHeight: 22, color: colors.ink },
  tile: {
    width: 52,
    height: 52,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 2,
    alignItems: 'center',
    alignContent: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 12,
    backgroundColor: colors.greenWash,
  },
  quarter: { width: 25, height: 25, overflow: 'hidden', backgroundColor: colors.greenTint },
}));
