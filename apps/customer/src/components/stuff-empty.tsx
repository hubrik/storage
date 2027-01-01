// What Stuff shows when there is nothing to list: still loading, nothing stored yet, or nothing found.

import { useEffect } from 'react';
import { Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { Button } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

/** Tiles where the things will be. */
export function StuffLoading({ list }: { list: boolean }) {
  const styles = useStyles();
  const still = useReducedMotion();
  const opacity = useSharedValue(1);
  useEffect(() => {
    if (!still) opacity.set(withRepeat(withTiming(0.5, { duration: 800 }), -1, true));
  }, [still, opacity]);
  const pulse = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return (
    <Animated.View role="status" aria-label="Loading your things" style={[styles.tiles, pulse]}>
      {Array.from({ length: 6 }, (_, i) => (
        <View key={i} style={list ? styles.row : styles.tile} />
      ))}
    </Animated.View>
  );
}

export function NothingStored({
  onAdd,
  onBook,
}: {
  onAdd: () => void;
  /** Left out while our storage is not open to them. */
  onBook?: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.nothing}>
      <Svg width={200} height={130} viewBox="0 0 200 130" aria-hidden>
        <Path
          d="M14 6v118 M186 6v118 M14 64h172 M14 118h172"
          stroke={colors.green}
          strokeWidth={6}
        />
        <Path d="M30 30h56v31H30z M114 84h56v31h-56z" fill={colors.storedTint} />
        <Path d="M114 30h56v31h-56z M30 84h56v31H30z" fill={colors.greenTint} />
        <Path
          d="M50 42h16 M134 42h16 M50 96h16 M134 96h16"
          stroke={colors.white}
          strokeWidth={6}
          strokeLinecap="round"
        />
      </Svg>
      <Text accessibilityRole="header" style={styles.h2}>
        {onBook ? 'Store your stuff' : 'Know what you have'}
      </Text>
      <Text style={styles.text}>
        Take photos of your things and say where they are, so you always know what you have and
        where to find it.
        {onBook && ' Need more room? We can pick things up and store them for you.'}
      </Text>
      <View style={styles.ways}>
        <View style={{ flex: 1 }}>
          <Button label="Add item" onPress={onAdd} />
        </View>
        {onBook && (
          <View style={{ flex: 1 }}>
            <Button label="Book a pickup" variant="secondary" onPress={onBook} />
          </View>
        )}
      </View>
    </View>
  );
}

export function NothingFound({
  query,
  filtered,
  onClearSearch,
  onClearFilters,
}: {
  query: string;
  filtered: boolean;
  onClearSearch: () => void;
  onClearFilters: () => void;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.nothing, { marginTop: 24 }]}>
      <Text style={styles.text}>
        {!query
          ? 'Nothing fits all of that.'
          : filtered
            ? `Nothing here matches “${query}” with these filters.`
            : `Nothing here matches “${query}”.`}
      </Text>
      {filtered ? (
        <Button label="Clear all filters" variant="secondary" onPress={onClearFilters} />
      ) : (
        <Button label="Show everything" variant="secondary" onPress={onClearSearch} />
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: {
    height: 176,
    flexGrow: 1,
    flexBasis: '40%',
    borderRadius: 16,
    backgroundColor: colors.border,
  },
  row: { height: 78, flexBasis: '100%', borderRadius: 16, backgroundColor: colors.border },
  nothing: { alignItems: 'center', gap: 14, paddingHorizontal: 12, marginVertical: 12 },
  ways: { alignSelf: 'stretch', flexDirection: 'row', gap: 10 },
  h2: { fontFamily: type.heading, fontSize: 22, lineHeight: 28, color: colors.ink },
  text: {
    textAlign: 'center',
    fontFamily: type.body,
    fontSize: 15,
    lineHeight: 22,
    color: colors.muted,
  },
}));
