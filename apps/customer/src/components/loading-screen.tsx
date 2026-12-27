// The logo and signature line in the middle of the screen, each time the app starts. The phone shows
// the same picture before our code runs (expo-splash-screen in app.json), at the same size and place,
// so the two look like one screen. Change the picture, its width or the colour in both.
import { APP_NAME } from '@storage/ui';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, View } from 'react-native';
import Animated, { FadeOut } from 'react-native-reanimated';
import picture from '@/assets/images/loading.png';

/** Long enough to read the line. */
const SHOWN_MS = 1500;

// The phone's own picture stays until ours is there.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);
const hidePhonePicture = () => void SplashScreen.hideAsync().catch(() => undefined);

/** Goes over the app, which loads under it. Leaves for good once the app is ready. */
export function LoadingScreen({ ready }: { ready: boolean }) {
  const [read, setRead] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setRead(true);
      hidePhonePicture();
    }, SHOWN_MS);
    return () => clearTimeout(timer);
  }, []);

  if (read && ready && !done) setDone(true);
  if (done) return null;
  return (
    <Animated.View exiting={FadeOut.duration(300)} style={styles.screen} accessibilityViewIsModal>
      <StatusBar style="light" />
      <Image
        source={picture}
        style={styles.picture}
        accessible
        accessibilityLabel={`${APP_NAME}. The art of keeping things.`}
        onLoadEnd={hidePhonePicture}
      />
      {read && (
        <View style={styles.wait}>
          <ActivityIndicator color="#FAEDD2" accessibilityLabel="Loading" />
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#012416',
  },
  picture: { width: 240, height: 100 },
  wait: { position: 'absolute', bottom: 96 },
});
