// A room at an angle, with its shelves and bins as blocks. Tapping one opens it. One can be lit up.
import type { SiteMapPlace } from '@storage/api';
import {
  bestTurn,
  placeNear,
  room3d,
  type Face,
  type Look,
  type OwnPlace,
  type Point,
  type Turn,
} from '@storage/core';
import { radii, touch, type Colors } from '@storage/ui';
import { useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
} from 'react-native';
import Svg, { Line, Polygon } from 'react-native-svg';
import { LineIcon } from '@/components/line-icon';
import { Body } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { tapped } from '@/lib/tap';
import { themedStyles, useColors } from '@/lib/theme';

/** Around the drawing, so that names at the edge fit. */
const PAD = 16;
/** For text at its usual size. Larger text on the phone makes the names larger, up to a point. */
const NAME = { height: 20, letter: 7, edges: 12, most: 92, scale: 1.3 };
/** How far beside a small block a finger may land, in points. */
const REACH = 18;
const CLOSER = 2.4;

export function PlaceMap3d({
  map,
  places,
  room,
  highlight,
  onOpen,
}: {
  map: SiteMapPlace[];
  /** For their heights, which the map does not have. */
  places: OwnPlace[];
  room: SiteMapPlace;
  /** The one to light up. */
  highlight?: string;
  onOpen: (placeId: string) => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const { width: screen, fontScale } = useWindowDimensions();
  const larger = Math.min(NAME.scale, Math.max(1, fontScale));
  const heightOf = useMemo(() => {
    const heights = new Map(places.map((p) => [p.id, p.height]));
    return (id: string) => heights.get(id) ?? null;
  }, [places]);
  const first = useMemo(
    () => (highlight ? bestTurn(map, room, heightOf, highlight) : 0),
    [map, room, heightOf, highlight],
  );
  const [turned, setTurned] = useState(0);
  const [closer, setCloser] = useState(false);
  const turn = ((first + turned) % 4) as Turn;
  const scene = useMemo(() => room3d(map, room, heightOf, turn), [map, room, heightOf, turn]);
  if (scene.pieces.length === 0) return <Body muted>There is nothing to draw in it yet.</Body>;

  // 42: the edges of the screen and of the sheet.
  const sheet = Math.min(screen, 720) - 42;
  const width = closer ? sheet * CLOSER : sheet;
  const { bounds } = scene;
  /** Points to an inch. */
  const scale = (width - 2 * PAD) / bounds.width;
  const height = bounds.depth * scale + 2 * PAD;
  const at = (p: Point): Point => ({
    x: PAD + (p.x - bounds.x) * scale,
    y: PAD + (p.y - bounds.y) * scale,
  });
  const corners = (f: Face) =>
    f.points
      .map(at)
      .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');
  const lit = scene.faces.filter((f) => f.placeId !== null && f.placeId === highlight);
  const litPlace = lit.length > 0 ? map.find((p) => p.id === highlight) : undefined;
  const litBox = lit.length > 0 ? around(lit.flatMap((f) => f.points).map(at)) : undefined;
  const names = nameSpots(
    [
      ...(litPlace && litBox
        ? [{ place: litPlace, at: { x: litBox.left + litBox.wide / 2, y: litBox.top }, lit: true }]
        : []),
      ...scene.pieces
        .filter((p) => p.place.id !== highlight)
        .map((p) => ({ place: p.place, at: at(p.at), lit: false })),
    ],
    { width, height },
    larger,
    litBox,
  );
  /** What is lit up in the middle, or else the middle of the room. */
  const middle = litBox
    ? { x: litBox.left + litBox.wide / 2, y: litBox.top + litBox.high / 2 }
    : { x: width / 2, y: height / 2 };
  const high = closer ? height / CLOSER : height;
  const start = {
    x: Math.max(0, Math.min(middle.x - sheet / 2, width - sheet)),
    y: Math.max(0, Math.min(middle.y - high / 2, height - high)),
  };
  const drawn = (f: Face, i: number) => (
    <Polygon
      key={i}
      points={corners(f)}
      fill={paint(f, f.placeId !== null && f.placeId === highlight, colors)}
      stroke={f.look === 'floor' ? 'none' : colors.ink}
      strokeOpacity={f.look === 'wall' ? 0.25 : 0.55}
      strokeWidth={0.6}
      strokeLinejoin="round"
    />
  );
  const press = (e: GestureResponderEvent) => {
    // A browser has the position under another name.
    const { locationX, locationY, offsetX, offsetY } = e.nativeEvent as typeof e.nativeEvent & {
      offsetX?: number;
      offsetY?: number;
    };
    const x = locationX ?? offsetX ?? 0;
    const y = locationY ?? offsetY ?? 0;
    const id = placeNear(
      scene.faces,
      { x: (x - PAD) / scale + bounds.x, y: (y - PAD) / scale + bounds.y },
      REACH / scale,
    );
    if (id) onOpen(id);
  };
  return (
    <>
      <View accessibilityLabel={`3D map of ${room.name}`} role="group" style={styles.sheet}>
        {/* A new one for each side and size, so that it starts at what is lit up. */}
        <Window
          key={`${turn} ${closer}`}
          at={start}
          size={{ width, height }}
          high={high}
          still={!closer}
        >
          {/* The names are the buttons for a screen reader. */}
          <Pressable
            accessible={false}
            aria-hidden
            tabIndex={-1}
            testID="map-3d"
            onPress={press}
            style={{ width, height }}
          >
            <View style={{ pointerEvents: 'none' }}>
              <Svg width={width} height={height} aria-hidden>
                {scene.faces.filter((f) => f.placeId === null).map(drawn)}
                {scene.edges.map((e, i) => {
                  const [from, to] = [at(e.from), at(e.to)];
                  return (
                    <Line
                      key={i}
                      x1={from.x}
                      y1={from.y}
                      x2={to.x}
                      y2={to.y}
                      stroke={e.door ? colors.greenLight : colors.ink}
                      strokeWidth={e.door ? 5 : 2}
                      strokeLinecap="round"
                    />
                  );
                })}
                {scene.faces.filter((f) => f.placeId !== null).map(drawn)}
                {/* Its outline once more, through whatever stands in front of it. */}
                {lit.map((f, i) => (
                  <Polygon
                    key={`lit ${i}`}
                    points={corners(f)}
                    fill="none"
                    stroke={colors.saleOrange}
                    strokeWidth={1.5}
                    strokeLinejoin="round"
                  />
                ))}
              </Svg>
            </View>
          </Pressable>
          {names.map(({ place, left, top, wide, high, lit: on }) => (
            <Pressable
              key={place.id}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => onOpen(place.id)}
              style={[styles.name, on && styles.nameLit, { left, top, width: wide, height: high }]}
            >
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={NAME.scale}
                style={[styles.nameText, on && styles.nameTextLit]}
              >
                {place.name}
              </Text>
            </Pressable>
          ))}
        </Window>
        <View style={styles.tools}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Turn ${room.name}`}
            onPress={() => {
              tapped();
              setTurned(turned + 1);
            }}
            style={({ pressed }) => [styles.tool, pressed && { opacity: 0.6 }]}
          >
            <LineIcon name="turn" size={20} color={colors.green} />
            <Text style={styles.toolText}>Turn</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={closer ? `Show all of ${room.name}` : `Closer to ${room.name}`}
            onPress={() => {
              tapped();
              setCloser(!closer);
            }}
            style={({ pressed }) => [styles.tool, pressed && { opacity: 0.6 }]}
          >
            <LineIcon name={closer ? 'minus' : 'plus'} size={20} color={colors.green} />
            <Text style={styles.toolText}>{closer ? 'Show all' : 'Closer'}</Text>
          </Pressable>
        </View>
      </View>
      {scene.unplaced.length > 0 && (
        <Body muted>No space on the map for {scene.unplaced.map((p) => p.name).join(', ')}.</Body>
      )}
    </>
  );
}

/** Shows a part of what is bigger than the sheet. It can be dragged in both directions. */
function Window({
  at,
  size,
  high,
  still,
  children,
}: {
  /** Where to start. */
  at: Point;
  size: { width: number; height: number };
  high: number;
  still: boolean;
  children: ReactNode;
}) {
  const down = useRef<ComponentRef<typeof ScrollView>>(null);
  const across = useRef<ComponentRef<typeof ScrollView>>(null);
  // An iPhone starts there by itself, a browser has to be told.
  return (
    <ScrollView
      ref={down}
      nestedScrollEnabled
      scrollEnabled={!still}
      bounces={false}
      contentOffset={{ x: 0, y: at.y }}
      onContentSizeChange={() => down.current?.scrollTo({ y: at.y, animated: false })}
      style={{ height: high, flexGrow: 0 }}
    >
      <ScrollView
        ref={across}
        horizontal
        scrollEnabled={!still}
        bounces={false}
        contentOffset={{ x: at.x, y: 0 }}
        onContentSizeChange={() => across.current?.scrollTo({ x: at.x, animated: false })}
        contentContainerStyle={size}
      >
        {children}
      </ScrollView>
    </ScrollView>
  );
}

type Spot = { left: number; top: number; wide: number; high: number };

function around(points: readonly Point[]): Spot {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  return { left, top, wide: Math.max(...xs) - left, high: Math.max(...ys) - top };
}

type Named = { place: SiteMapPlace; at: Point; lit: boolean };

/** Where each name goes: on its block, or just beside it when another name is there. */
function nameSpots(
  named: readonly Named[],
  sheet: { width: number; height: number },
  /** How much larger than usual the text is. */
  larger: number,
  /** What is lit up, which no name may cover. */
  keepFree?: Spot,
) {
  const high = NAME.height * larger;
  const taken: Spot[] = keepFree ? [keepFree] : [];
  return named.flatMap(({ place, at, lit }) => {
    const wide = Math.min(
      NAME.most * larger,
      place.name.length * NAME.letter * larger + NAME.edges,
    );
    // The one that is lit up has its name above it, so that it can be seen.
    const up = lit ? -high - 4 : -high / 2;
    for (const [dx, dy] of [
      [0, 0],
      [0, -14],
      [0, 14],
      [-22, 0],
      [22, 0],
      [0, -26],
      [0, 26],
      [-34, 14],
      [34, 14],
      [0, 40],
      [0, -40],
      [-34, -14],
      [34, -14],
      [-48, 0],
      [48, 0],
    ] as const) {
      const left = Math.max(2, Math.min(at.x - wide / 2 + dx, sheet.width - wide - 2));
      const top = Math.max(2, Math.min(at.y + up + dy, sheet.height - high - 2));
      const clear = taken.every(
        (t) =>
          left >= t.left + t.wide + 1 ||
          t.left >= left + wide + 1 ||
          top >= t.top + t.high + 1 ||
          t.top >= top + high + 1,
      );
      if (!clear) continue;
      taken.push({ left, top, wide, high });
      return [{ place, lit, left, top, wide, high }];
    }
    // No space for it. Its block can still be tapped.
    return [];
  });
}

const SHADE = { top: 0, left: 0.1, right: 0.2 } as const;

function paint(face: Face, lit: boolean, colors: Colors): string {
  const base: Record<Look, string> = {
    floor: colors.paper,
    wall: colors.soldTint,
    door: colors.greenLight,
    area: colors.white,
    shelf: colors.borderField,
    bin: colors.white,
    full: colors.greenTint,
    spot: colors.borderStrong,
  };
  return darker(lit ? colors.saleOrange : base[face.look], SHADE[face.side]);
}

/** "#rrggbb", with some black in it. */
function darker(color: string, by: number): string {
  const part = (from: number) =>
    Math.round(parseInt(color.slice(from, from + 2), 16) * (1 - by))
      .toString(16)
      .padStart(2, '0');
  return `#${part(1)}${part(3)}${part(5)}`;
}

const useStyles = themedStyles((colors) => ({
  sheet: {
    overflow: 'hidden',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  name: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  nameLit: { zIndex: 1, borderColor: colors.saleOrange, backgroundColor: colors.saleOrange },
  nameText: { fontFamily: type.semibold, fontSize: 11, lineHeight: 14, color: colors.ink },
  nameTextLit: { color: colors.paper },
  tools: { flexDirection: 'row', justifyContent: 'flex-end' },
  tool: {
    minWidth: touch.min,
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
  },
  toolText: { fontFamily: type.semibold, fontSize: 15, color: colors.green },
}));
