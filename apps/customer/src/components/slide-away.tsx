// The top of a tab and the tab bar slide out of the way while someone scrolls down, and come back as
// soon as they scroll up. They follow the finger, and finish on their own when it lets go.
import { BottomTabBar, type BottomTabBarProps } from 'expo-router/js-tabs';
import { useFocusEffect } from 'expo-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AccessibilityInfo, Platform, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/lib/theme';

const BAR_HEIGHT = 66;
/** How far the plus button stands out above the tab bar, with some to spare. */
const ABOVE_BAR = 24;
/** The usual height of the top part, until it has been measured. */
const TOP_HEIGHT = 68;
const MS = 200;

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

/**
 * A tab with a top part that slides away. The list inside is an Animated one: it takes `scroll` as
 * props, and leaves `top` and `bottom` free around what is in it.
 */
export function SlidingScreen({
  header,
  children,
}: {
  header: ReactNode;
  children: (room: {
    top: number;
    bottom: number;
    scroll: ReturnType<typeof useSliding>;
  }) => ReactNode;
}) {
  const colors = useColors();
  const away = useAway();
  const bottom = useTabBarHeight();
  const [top, setTop] = useState(TOP_HEIGHT);
  const scroll = useSliding(top);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: -away.get() * top }] }));
  return (
    // The strip behind the clock stays, so that the time can be read.
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.paper }}>
      <View style={{ flex: 1, overflow: 'hidden' }}>
        {/* First, so that it is read out first. */}
        <Animated.View
          onLayout={(e) => setTop(e.nativeEvent.layout.height)}
          style={[
            {
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              zIndex: 1,
              paddingHorizontal: 20,
              paddingVertical: 12,
              backgroundColor: colors.paper,
            },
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

function useSliding(top: number) {
  const away = useAway();
  const still = useScreenReader();
  const last = useSharedValue(0);
  const length = useSharedValue(0);
  const focused = useSharedValue(false);
  const room = useRef(0);

  const show = useCallback(() => away.set(withTiming(0, { duration: MS })), [away]);
  // Both are there on every tab that is opened, however far down it was left.
  useFocusEffect(
    useCallback(() => {
      focused.set(true);
      show();
      return () => focused.set(false);
    }, [focused, show]),
  );
  useEffect(() => {
    if (still) show();
  }, [still, show]);

  function settle(y: number) {
    'worklet';
    const now = away.get();
    if (!focused.get() || now === 0 || now === 1) return;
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
      // Nor is the jump when the list itself gets longer or shorter, as when a search is cleared.
      const resized = e.contentSize.height !== length.get();
      length.set(e.contentSize.height);
      if (resized) return;
      if (still || !focused.get() || moved === 0) return;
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
