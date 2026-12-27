// The top of a screen, and the tab bar on a tab, slide out of the way while someone scrolls down, and
// come back as soon as they scroll up. They follow the finger, and finish on their own when it lets go.
import { BottomTabBar, type BottomTabBarProps } from 'expo-router/js-tabs';
import { useIsFocused } from 'expo-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefAttributes,
} from 'react';
import {
  AccessibilityInfo,
  Platform,
  type ScrollView,
  View,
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

type Room = {
  top: number;
  bottom: number;
  scroll: SlidingState['scroll'];
  /** Goes first in the list: what is above the bar, and the room for the bar itself. */
  aboveBar: (content: ReactNode) => ReactNode;
};
type SlidingState = ReturnType<typeof useSliding>;

/**
 * A tab with a top part that slides away. The list inside is an Animated one: it takes `scroll` as
 * props, and leaves `top` and `bottom` free around what is in it.
 *
 * With a `bar`, the list starts with `aboveBar`. The bar begins under that, moves up with the list
 * until it is right under the top part, and from there on slides away and comes back with it.
 */
export function SlidingScreen({
  header,
  bar,
  list,
  children,
}: {
  header: ReactNode;
  bar?: ReactNode;
  /** The key of the list. Another list starts at the top. */
  list?: string;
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
      bar={bar}
      list={list}
      color={colors.paper}
      bottom={useTabBarHeight()}
      edges={['top']}
    >
      {children}
    </Sliding>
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
  // `ref` goes to the ScrollView with the rest.
  ScrollViewProps & RefAttributes<ComponentRef<typeof ScrollView>>,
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
  bar,
  list,
  color,
  bottom,
  edges,
  children,
}: {
  away: SharedValue<number>;
  open: boolean;
  header: ReactNode;
  headerStyle: ViewStyle;
  bar?: ReactNode;
  list?: string;
  color: ColorValue;
  bottom: number;
  edges: Edge[];
  children: (room: Room) => ReactNode;
}) {
  const [top, setTop] = useState(TOP_HEIGHT);
  const [barHeight, setBarHeight] = useState(0);
  const both = top + barHeight;
  const { scroll, above, y } = useSliding(away, open, both);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: -away.get() * both }] }));
  // Pulling the list down takes the bar along.
  const slideBar = useAnimatedStyle(() => ({
    transform: [{ translateY: Math.max(0, above.get() - y.get()) - away.get() * both }],
  }));
  useEffect(() => y.set(0), [list, y]);

  const aboveBar = (content: ReactNode) => (
    <View>
      <View onLayout={(e) => above.set(e.nativeEvent.layout.height)}>{content}</View>
      <View style={{ height: barHeight }} />
    </View>
  );
  return (
    // The strip behind the clock stays, so that the time can be read.
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: color }}>
      <View style={{ flex: 1, overflow: 'hidden' }}>
        {/* First, so that it is read out first. */}
        <Animated.View
          onLayout={(e) => setTop(e.nativeEvent.layout.height)}
          style={[
            { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 2, backgroundColor: color },
            headerStyle,
            slide,
          ]}
        >
          {header}
        </Animated.View>
        {bar !== undefined && (
          <Animated.View
            onLayout={(e) => setBarHeight(e.nativeEvent.layout.height)}
            style={[
              { position: 'absolute', top, left: 0, right: 0, zIndex: 1, backgroundColor: color },
              slideBar,
            ]}
          >
            {bar}
          </Animated.View>
        )}
        {children({ top, bottom, scroll, aboveBar })}
      </View>
    </SafeAreaView>
  );
}

function useSliding(away: SharedValue<number>, open: boolean, top: number) {
  const still = useScreenReader();
  const last = useSharedValue(0);
  /** How far the list is, also past either end. */
  const at = useSharedValue(0);
  /** The height of what is above the bar. The top part waits until that has scrolled by. */
  const above = useSharedValue(0);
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
    away.set(withTiming(now > 0.5 && y - above.get() >= top ? 1 : 0, { duration: MS }));
  }

  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      // The keyboard makes room at the bottom. The web build does not say.
      const inset = (e.contentInset as typeof e.contentInset | undefined)?.bottom ?? 0;
      const most = e.contentSize.height - e.layoutMeasurement.height + inset;
      at.set(e.contentOffset.y);
      // Pulling past either end is not scrolling.
      const y = Math.max(0, Math.min(e.contentOffset.y, most));
      const moved = y - last.get();
      last.set(y);
      if (still || !open || moved === 0) return;
      const next = Math.max(0, Math.min(away.get() + moved / top, 1));
      away.set(Math.min(next, Math.max(0, y - above.get()) / top));
    },
    onEndDrag: (e) => {
      // Let go while it moves: it settles when it stops.
      if (Math.abs(e.velocity?.y ?? 0) < 0.05) settle(e.contentOffset.y);
    },
    onMomentumEnd: (e) => settle(e.contentOffset.y),
  });

  const scroll = {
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
  return { scroll, above, y: at };
}
