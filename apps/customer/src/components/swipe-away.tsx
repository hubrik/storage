// A card that can be swiped off the screen, to either side. What is under it then moves up.
import type { ReactNode } from 'react';
import { useWindowDimensions, type ViewProps } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

const MS = 180;
/** Points a second. A quick flick is enough, however short. */
const FLICK = 600;

function shortlyAfterNow() {
  'worklet';
  return Date.now() + 50;
}

/** For the part that is read out: a screen reader cannot swipe a card, and offers this instead. */
type PutAwayProps = Pick<ViewProps, 'accessibilityActions' | 'onAccessibilityAction'>;

export function SwipeAway({
  space,
  onAway,
  children,
}: {
  /** Under the card. It goes with it. */
  space: number;
  onAway: () => void;
  /** `tap` goes around what a tap does: a browser takes letting go of a swipe for a tap. */
  children: (props: PutAwayProps, tap: (press: () => void) => () => void) => ReactNode;
}) {
  const { width } = useWindowDimensions();
  const x = useSharedValue(0);
  const height = useSharedValue(0);
  /** From 0 to 1 while the room it took closes. */
  const closed = useSharedValue(0);

  /** Until when what looks like a tap is the end of a swipe. */
  const swiped = useSharedValue(0);

  const pan = usePanGesture({
    // Up and down is for the list, and a tap is for the card.
    activeOffsetX: [-12, 12],
    failOffsetY: [-12, 12],
    onUpdate: (e) => {
      'worklet';
      x.set(e.translationX);
    },
    onDeactivate: (e) => {
      'worklet';
      swiped.set(shortlyAfterNow());
      const far = Math.abs(e.translationX) > width / 3;
      const flicked =
        Math.abs(e.velocityX) > FLICK && Math.sign(e.velocityX) === Math.sign(e.translationX);
      if (e.canceled || !(far || flicked)) {
        x.set(withSpring(0, { damping: 30, stiffness: 300 }));
        return;
      }
      x.set(
        withTiming(Math.sign(e.translationX) * width, { duration: MS }, (there) => {
          if (!there) return;
          closed.set(
            withTiming(1, { duration: MS }, (done) => {
              if (done) scheduleOnRN(onAway);
            }),
          );
        }),
      );
    },
  });

  const room = useAnimatedStyle(() =>
    closed.get() === 0 ? {} : { height: height.get() * (1 - closed.get()), overflow: 'hidden' },
  );
  const card = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(Math.abs(x.get()) / width, 1) * 0.6,
    transform: [{ translateX: x.get() }],
  }));
  return (
    <Animated.View
      style={room}
      onLayout={(e) => {
        if (closed.get() === 0) height.set(e.nativeEvent.layout.height);
      }}
    >
      <GestureDetector gesture={pan}>
        <Animated.View style={[{ marginBottom: space }, card]}>
          {children(
            {
              accessibilityActions: [{ name: 'putAway', label: 'Put away' }],
              onAccessibilityAction: (e) => {
                if (e.nativeEvent.actionName === 'putAway') onAway();
              },
            },
            (press) => () => {
              if (Date.now() > swiped.get()) press();
            },
          )}
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}
