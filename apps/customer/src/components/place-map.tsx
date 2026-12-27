// A room drawn from above. Tapping a shelf, bin or room opens it.
import type { SiteMapPlace } from '@storage/api';
import { doorWall, roomLayout, roomWalls, type PlacedPlace, type Wall } from '@storage/core';
import { radii } from '@storage/ui';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Line } from 'react-native-svg';
import { Body } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

/** Around the room, for the thickness of its walls. */
const PAD = 8;
/** Inches. */
const DOOR = 36;

export function PlaceMap({
  map,
  room,
  highlight,
  onOpen,
}: {
  map: SiteMapPlace[];
  room: SiteMapPlace;
  /** The one to point out. */
  highlight?: string;
  onOpen: (placeId: string) => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const { width: screen } = useWindowDimensions();
  const { room: size, placed, unplaced } = roomLayout(map, room);
  if (placed.length === 0) return <Body muted>There is nothing to draw in it yet.</Body>;
  const walls = roomWalls(size, room.cutouts);
  const wall = room.door && doorWall(walls, room.door);
  // 42: the edges of the screen and of the sheet.
  const width = Math.min(screen, 720) - 42;
  /** Points to an inch. */
  const scale = (width - 2 * PAD) / size.width;
  const height = size.depth * scale + 2 * PAD;
  return (
    <>
      <View accessibilityLabel={`Map of ${room.name}`} role="group" style={styles.sheet}>
        <View style={{ width, height }}>
          {placed.map((p) => (
            <Piece
              key={p.place.id}
              map={map}
              at={p}
              scale={scale}
              highlighted={p.place.id === highlight}
              onOpen={onOpen}
            />
          ))}
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Svg width={width} height={height} aria-hidden>
              {walls.map((w) => (
                <Line
                  key={`${w.side} ${w.x1} ${w.y1}`}
                  {...onScreen(w, scale)}
                  stroke={colors.ink}
                  strokeWidth={3}
                  strokeLinecap="square"
                />
              ))}
              {wall && (
                <Line
                  {...onScreen(opening(wall), scale)}
                  stroke={colors.greenLight}
                  strokeWidth={5}
                />
              )}
            </Svg>
          </View>
        </View>
      </View>
      {unplaced.length > 0 && (
        <Body muted>No space on the map for {unplaced.map((p) => p.name).join(', ')}.</Body>
      )}
    </>
  );
}

type Ends = Pick<Wall, 'x1' | 'y1' | 'x2' | 'y2'>;

const onScreen = (l: Ends, scale: number): Ends => ({
  x1: PAD + l.x1 * scale,
  y1: PAD + l.y1 * scale,
  x2: PAD + l.x2 * scale,
  y2: PAD + l.y2 * scale,
});

/** The part of a wall that the door takes, in the middle of it. */
function opening({ x1, y1, x2, y2 }: Ends): Ends {
  const x = (x1 + x2) / 2;
  const y = (y1 + y2) / 2;
  const half = Math.min(DOOR, (x2 - x1 + y2 - y1) * 0.6) / 2;
  return y1 === y2
    ? { x1: x - half, x2: x + half, y1: y, y2: y }
    : { x1: x, x2: x, y1: y - half, y2: y + half };
}

function Piece({
  map,
  at,
  scale,
  highlighted,
  onOpen,
}: {
  map: SiteMapPlace[];
  at: PlacedPlace<SiteMapPlace>;
  scale: number;
  highlighted: boolean;
  onOpen: (placeId: string) => void;
}) {
  const styles = useStyles();
  const { place } = at;
  const bins = map.filter((p) => p.parent_id === place.id && p.kind === 'bin').length;
  const detail =
    place.kind === 'shelf'
      ? bins === 0
        ? 'no bins'
        : `${bins} ${bins === 1 ? 'bin' : 'bins'}`
      : undefined;
  const tall = at.depth * scale;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: highlighted }}
      onPress={() => onOpen(place.id)}
      style={[
        styles.piece,
        place.kind === 'shelf' && styles.shelf,
        place.kind === 'locker' && styles.room,
        highlighted && styles.highlighted,
        {
          left: PAD + at.x * scale,
          top: PAD + at.y * scale,
          width: at.width * scale,
          height: tall,
        },
      ]}
    >
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[styles.name, highlighted && styles.onHighlight]}
      >
        {place.name}
      </Text>
      {detail && tall > 36 && (
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[styles.bins, highlighted && styles.onHighlight]}
        >
          {detail}
        </Text>
      )}
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => ({
  sheet: {
    overflow: 'hidden',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  piece: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderRadius: 3,
    borderColor: colors.greenDark,
    backgroundColor: colors.greenTint,
  },
  shelf: { borderColor: colors.ink, backgroundColor: colors.paper },
  room: { borderWidth: 2, borderRadius: 0, borderColor: colors.ink, backgroundColor: colors.white },
  highlighted: { zIndex: 1, borderColor: colors.saleOrange, backgroundColor: colors.saleOrange },
  onHighlight: { color: colors.paper },
  name: { fontFamily: type.semibold, fontSize: 13, lineHeight: 16, color: colors.ink },
  bins: { fontFamily: type.body, fontSize: 12, lineHeight: 15, color: colors.muted },
}));
