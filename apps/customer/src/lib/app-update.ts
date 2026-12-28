// A new version of the app. The phone looks for one when the app starts, and gets it in the background.
// People rarely close the app, so this also looks when they come back to it.
import * as Updates from 'expo-updates';
import { useEffect } from 'react';
import { AppState } from 'react-native';

/** Expo asks not to look all the time. */
const AGAIN_MS = 10 * 60 * 1000;

async function getNewVersion() {
  const found = await Updates.checkForUpdateAsync();
  if (found.isAvailable || found.isRollBackToEmbedded) await Updates.fetchUpdateAsync();
}

/** True once a new version is on the phone and only waits for the app to start again. */
export function useUpdateReady(): boolean {
  const { isUpdatePending } = Updates.useUpdates();
  useEffect(() => {
    // Not in Expo Go or while developing.
    if (__DEV__ || !Updates.isEnabled || isUpdatePending) return;
    // The phone has just looked by itself.
    let looked = Date.now();
    const change = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || Date.now() - looked < AGAIN_MS) return;
      looked = Date.now();
      // Without a connection: the next time they come back.
      getNewVersion().catch(() => undefined);
    });
    return () => change.remove();
  }, [isUpdatePending]);
  return isUpdatePending;
}

/** Starts the app again, as the new version. In the colours of the loading screen, which comes next. */
export const startNewVersion = () =>
  Updates.reloadAsync({
    reloadScreenOptions: {
      backgroundColor: '#012416',
      spinner: { enabled: true, color: '#FAEDD2', size: 'medium' },
    },
  });
