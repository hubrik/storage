// The photos of a thing over the whole screen, to swipe through. A layer and not a Modal: iOS does not
// open a screen while a Modal is still closing, and "See details" opens one.
import { photoColors, radii, touch } from '@storage/ui';
import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  BackHandler,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
} from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LineIcon } from '@/components/line-icon';
import { type } from '@/lib/fonts';

export type ViewerPhoto = {
  /** What it is remembered by, as the link to a private photo changes. */
  key: string;
  /** Left out while its link is still on its way. */
  url?: string;
  /** The small copy the list has already, shown until the photo itself is there. */
  small?: { url: string; path: string };
};

export type Viewing = {
  title: string;
  photos: ViewerPhoto[];
  /** The one to start with. */
  start?: number;
  /** Gets the links, when they are only made for someone who looks. */
  load?: () => Promise<ViewerPhoto[]>;
  /** A button under the photos. It closes them first. */
  action?: { label: string; onPress: (at: number) => void; hidden?: (at: number) => boolean };
};

const ShowPhotos = createContext<(viewing: Viewing) => void>(() => undefined);
/** Shows photos over the tabs. */
export const useShowPhotos = () => useContext(ShowPhotos);

/** Around the tabs. A screen that is a sheet of its own puts PhotoViewer in itself. */
export function PhotoLayer({ children }: { children: ReactNode }) {
  const [viewing, setViewing] = useState<Viewing>();
  return (
    <ShowPhotos.Provider value={setViewing}>
      {/* What is under the photos is not read out while they are open. */}
      <View style={{ flex: 1 }} aria-hidden={Platform.OS !== 'web' && !!viewing}>
        {children}
      </View>
      {viewing && <PhotoViewer {...viewing} onClose={() => setViewing(undefined)} />}
    </ShowPhotos.Provider>
  );
}

export function PhotoViewer({
  title,
  photos: known,
  start = 0,
  load,
  action,
  onClose,
}: Viewing & { onClose: () => void }) {
  const [loaded, setLoaded] = useState<ViewerPhoto[]>();
  const [failed, setFailed] = useState(false);
  const [size, setSize] = useState<{ width: number; height: number }>();
  const [seen, setSeen] = useState(start);
  const pages = useRef<ScrollViewInstance>(null);
  const photos = loaded ?? known;
  const at = Math.min(seen, photos.length - 1);
  const many = photos.length > 1;

  // Once for each opening.
  const first = useRef(load);
  useEffect(() => {
    let open = true;
    first
      .current?.()
      .then((next) => open && setLoaded(next))
      .catch(() => open && setFailed(true));
    return () => {
      open = false;
    };
  }, []);

  // The back button of an Android phone closes the photos first.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => back.remove();
  }, [onClose]);

  function step(to: number) {
    if (size) pages.current?.scrollTo({ x: to * size.width, animated: true });
  }

  function measure({ nativeEvent: { layout } }: LayoutChangeEvent) {
    setSize({ width: layout.width, height: layout.height });
  }

  // There is a page to go to only once the pages have their size.
  const placed = useRef(false);
  function place() {
    if (placed.current || !size) return;
    placed.current = true;
    if (start > 0) pages.current?.scrollTo({ x: start * size.width, animated: false });
  }

  return (
    <Animated.View
      entering={FadeIn.duration(160)}
      exiting={FadeOut.duration(160)}
      style={[StyleSheet.absoluteFill, styles.layer]}
      role="dialog"
      aria-modal
      aria-label={`Photos of ${title}`}
      accessibilityViewIsModal
      onAccessibilityEscape={onClose}
    >
      <StatusBar style="light" />
      <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1 }}>
        <View style={styles.top}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close the photos"
            onPress={onClose}
            style={styles.round}
          >
            <LineIcon name="close" size={24} color={photoColors.text} />
          </Pressable>
        </View>
        {failed && (
          <Text accessibilityRole="alert" style={styles.error}>
            Could not load the photos. Close this and try again.
          </Text>
        )}
        <View style={{ flex: 1 }} onLayout={measure}>
          {size && (
            <ScrollView
              ref={pages}
              horizontal
              pagingEnabled
              // Focusable, like anything that scrolls.
              tabIndex={many ? 0 : undefined}
              role="group"
              aria-label="Photos"
              showsHorizontalScrollIndicator={false}
              scrollEventThrottle={16}
              onContentSizeChange={place}
              onScroll={({ nativeEvent: { contentOffset } }) => {
                const page = Math.round(contentOffset.x / size.width);
                setSeen(Math.max(0, Math.min(photos.length - 1, page)));
              }}
            >
              {photos.map((p, i) => (
                <Page
                  key={p.key}
                  photo={p}
                  size={size}
                  // The ones next to it are ready before they are swiped to.
                  near={Math.abs(i - at) <= 1}
                  label={many ? `${title}, photo ${i + 1} of ${photos.length}` : title}
                />
              ))}
            </ScrollView>
          )}
        </View>
        <View style={styles.bottom}>
          {many && (
            <View style={styles.steps}>
              <Step
                name="back"
                label="Previous photo"
                off={at === 0}
                onPress={() => step(at - 1)}
              />
              <Text role="status" style={styles.count}>
                Photo {at + 1} of {photos.length}
              </Text>
              <Step
                name="next"
                label="Next photo"
                off={at === photos.length - 1}
                onPress={() => step(at + 1)}
              />
            </View>
          )}
          {action && !action.hidden?.(at) && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                onClose();
                action.onPress(at);
              }}
              style={styles.action}
            >
              <Text style={styles.actionText}>{action.label}</Text>
            </Pressable>
          )}
        </View>
      </SafeAreaView>
    </Animated.View>
  );
}

function Page({
  photo: { key, url, small },
  size,
  near,
  label,
}: {
  photo: ViewerPhoto;
  size: { width: number; height: number };
  near: boolean;
  label: string;
}) {
  const [wanted, setWanted] = useState(near);
  if (near && !wanted) setWanted(true);
  const picture = wanted && (url || small) && (
    // The name is on this and not on the picture: on the web expo-image leaves it out.
    <View accessible role="img" aria-label={label}>
      <Image
        source={url ? { uri: url, cacheKey: key } : { uri: small!.url, cacheKey: small!.path }}
        placeholder={small && { uri: small.url, cacheKey: small.path }}
        placeholderContentFit="contain"
        contentFit="contain"
        cachePolicy="memory-disk"
        accessible={false}
        accessibilityLabel=""
        style={size}
      />
    </View>
  );
  if (Platform.OS !== 'ios') return <View style={size}>{picture}</View>;
  // Two fingers make it bigger.
  return (
    <ScrollView
      style={size}
      contentContainerStyle={size}
      minimumZoomScale={1}
      maximumZoomScale={4}
      bouncesZoom
      centerContent
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
    >
      {picture}
    </ScrollView>
  );
}

function Step({
  name,
  label,
  off,
  onPress,
}: {
  name: 'back' | 'next';
  label: string;
  off: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={off}
      aria-disabled={off}
      onPress={onPress}
      style={[styles.round, off && { opacity: 0.35 }]}
    >
      <LineIcon name={name} size={24} color={photoColors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  layer: { backgroundColor: photoColors.back },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 20,
    paddingRight: 12,
    paddingVertical: 8,
  },
  title: { flex: 1, fontFamily: type.semibold, fontSize: 16, color: photoColors.text },
  round: {
    width: touch.min,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  error: {
    paddingHorizontal: 20,
    paddingBottom: 12,
    textAlign: 'center',
    fontFamily: type.body,
    fontSize: 14,
    color: photoColors.text,
  },
  bottom: { gap: 8, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12 },
  steps: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  count: { fontFamily: type.body, fontSize: 14, color: photoColors.text },
  action: {
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    backgroundColor: photoColors.button,
  },
  actionText: { fontFamily: type.semibold, fontSize: 16, color: photoColors.onButton },
});
