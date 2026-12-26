// The top of a screen, and the tab bar on a tab, slide out of the way while someone scrolls down, and
// come back as soon as they scroll up. They follow the finger, and finish on their own when it lets go.
import { BottomTabBar, type BottomTabBarProps } from 'expo-router/js-tabs';
import { useFocusEffect, useIsFocused } from 'expo-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AccessibilityInfo,
  Platform,
  View,
  Text,
  type ColorValue,
  type LayoutChangeEvent,
  type ScrollViewProps,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets, type Edge } from 'react-native-safe-area-context';
import { useColors } from '@/lib/theme';

const BAR_HEIGHT = 66;
/** How far the plus button stands out above the tab bar, with some to spare. */
const ABOVE_BAR = 24;
/** The usual height of the top part, until it has been measured. */
const TOP_HEIGHT = 68;
const MS = 200;
/** A browser moves a list along when it gets longer, as when a search is cleared. A phone does not. */
const STAY = Platform.OS === 'web' ? ({ overflowAnchor: 'none' } as ViewStyle) : undefined;

/** 0 when both are in place, 1 when both are gone. The tabs share it. */
const Away = createContext<SharedValue<number> | undefined>(undefined);

function useAway() {
  const away = useContext(Away);
  if (!away) throw new Error('Only for screens inside SlideAway');
  return away;
}

export const useTabBarHeight = () => BAR_HEIGHT + useSafeAreaInsets().bottom;

/** Around the tabs. */
export function SlideAway({ children }: { children: ReactNode }) {
  const away = useSharedValue(0);
  return <Away.Provider value={away}>{children}</Away.Provider>;
}

/** The tab bar, over the bottom of the screen. */
export function SlidingTabBar(props: BottomTabBarProps) {
  const away = useAway();
  const height = useTabBarHeight();
  const slide = useAnimatedStyle(() => ({
    transform: [{ translateY: away.get() * (height + ABOVE_BAR) }],
  }));
  return (
    <Animated.View
      style={[{ position: 'absolute', left: 0, right: 0, bottom: 0, height }, slide]}
      pointerEvents="box-none"
    >
      <BottomTabBar {...props} />
    </Animated.View>
  );
}

/** Someone who has the screen read out needs both to stay where they are. */
function useScreenReader() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    // A browser always says yes.
    if (Platform.OS === 'web') return;
    AccessibilityInfo.isScreenReaderEnabled()
      .then(setOn)
      .catch(() => undefined);
    const change = AccessibilityInfo.addEventListener('screenReaderChanged', setOn);
    return () => change.remove();
  }, []);
  return on;
}

type Room = { top: number; bottom: number; scroll: ReturnType<typeof useSliding> };

/**
 * A tab with a top part that slides away. The list inside is an Animated one: it takes `scroll` as
 * props, and leaves `top` and `bottom` free around what is in it.
 */
export function SlidingScreen({
  header,
  children,
}: {
  header: ReactNode;
  children: (room: Room) => ReactNode;
}) {
  const colors = useColors();
  return (
    <Sliding
      away={useAway()}
      // Tabs opened before stay under this one, and share where the bars are.
      open={useIsFocused()}
      header={header}
      headerStyle={{ paddingHorizontal: 20, paddingVertical: 12 }}
      color={colors.paper}
      bottom={useTabBarHeight()}
      edges={['top']}
    >
      {(room) => (
        <>
          <Probe />
          {children(room)}
        </>
      )}
    </Sliding>
  );
}

function Probe() {
  const [old, setOld] = useState('never told');
  useFocusEffect(
    useCallback(() => {
      setOld('told');
      return () => setOld('untold');
    }, []),
  );
  return (
    <Text
      testID="probe"
      style={{ position: 'absolute', zIndex: 9, bottom: 330, right: 8, backgroundColor: 'yellow', fontSize: 18 }}
    >
      old way: {old}
    </Text>
  );
}

/** A screen over the tabs, which scrolls under a top part that slides away. */
export function SlidingPage({
  header,
  color,
  padding = 20,
  above = padding,
  contentStyle,
  children,
  ...props
}: Omit<
  ScrollViewProps,
  'style' | 'contentContainerStyle' | 'onScroll' | 'onLayout' | 'refreshControl'
> & {
  header: ReactNode;
  color?: ColorValue;
  /** At the sides. */
  padding?: number;
  /** Above the top part. */
  above?: number;
  contentStyle?: ViewStyle;
  /** `top` is how far down the content starts. */
  refreshControl?: (top: number) => ScrollViewProps['refreshControl'];
}) {
  const colors = useColors();
  const { refreshControl, ...rest } = props;
  return (
    <Sliding
      away={useSharedValue(0)}
      open
      header={header}
      headerStyle={{ paddingTop: above, paddingHorizontal: padding, paddingBottom: 12 }}
      color={color ?? colors.paper}
      bottom={0}
      edges={['top', 'bottom']}
    >
      {({ top, scroll }) => (
        <Animated.ScrollView
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          {...rest}
          {...scroll}
          refreshControl={refreshControl?.(top)}
          contentContainerStyle={[
            { paddingTop: top, paddingHorizontal: padding, paddingBottom: 40 },
            contentStyle,
          ]}
        >
          {children}
        </Animated.ScrollView>
      )}
    </Sliding>
  );
}

function Sliding({
  away,
  open,
  header,
  headerStyle,
  color,
  bottom,
  edges,
  children,
}: {
  away: SharedValue<number>;
  open: boolean;
  header: ReactNode;
  headerStyle: ViewStyle;
  color: ColorValue;
  bottom: number;
  edges: Edge[];
  children: (room: Room) => ReactNode;
}) {
  const [top, setTop] = useState(TOP_HEIGHT);
  const scroll = useSliding(away, open, top);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: -away.get() * top }] }));
  return (
    // The strip behind the clock stays, so that the time can be read.
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: color }}>
      <View style={{ flex: 1, overflow: 'hidden' }}>
        {/* First, so that it is read out first. */}
        <Animated.View
          onLayout={(e) => setTop(e.nativeEvent.layout.height)}
          style={[
            { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1, backgroundColor: color },
            headerStyle,
            slide,
          ]}
        >
          {header}
        </Animated.View>
        {children({ top, bottom, scroll })}
      </View>
    </SafeAreaView>
  );
}

function useSliding(away: SharedValue<number>, open: boolean, top: number) {
  const still = useScreenReader();
  const last = useSharedValue(0);
  const room = useRef(0);

  const show = useCallback(() => away.set(withTiming(0, { duration: MS })), [away]);
  // Both are there on every tab that is opened, however far down it was left. Not useFocusEffect:
  // right after signing in, the first tab is not told that it has come into view.
  useEffect(() => {
    if (open || still) show();
  }, [open, still, show]);

  function settle(y: number) {
    'worklet';
    const now = away.get();
    if (!open || now === 0 || now === 1) return;
    // Near the top there is nothing under the top part yet.
    away.set(withTiming(now > 0.5 && y >= top ? 1 : 0, { duration: MS }));
  }

  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      // The keyboard makes room at the bottom. The web build does not say.
      const inset = (e.contentInset as typeof e.contentInset | undefined)?.bottom ?? 0;
      const most = e.contentSize.height - e.layoutMeasurement.height + inset;
      // Pulling past either end is not scrolling.
      const y = Math.max(0, Math.min(e.contentOffset.y, most));
      const moved = y - last.get();
      last.set(y);
      if (still || !open || moved === 0) return;
      const next = Math.max(0, Math.min(away.get() + moved / top, 1));
      away.set(Math.min(next, y / top));
    },
    onEndDrag: (e) => {
      // Let go while it moves: it settles when it stops.
      if (Math.abs(e.velocity?.y ?? 0) < 0.05) settle(e.contentOffset.y);
    },
    onMomentumEnd: (e) => settle(e.contentOffset.y),
  });

  return {
    style: STAY,
    onScroll,
    scrollEventThrottle: 16,
    // A list that starts again, as with another view, starts at the top.
    onLayout: (e: LayoutChangeEvent) => {
      room.current = e.nativeEvent.layout.height;
      show();
    },
    // Nor can they stay away when there is too little left to scroll, as after a search.
    onContentSizeChange: (_: number, height: number) => {
      if (height - room.current < last.get()) show();
    },
  };
}
