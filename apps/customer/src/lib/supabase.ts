import AsyncStorage from '@react-native-async-storage/async-storage';
import { createStorageClient } from '@storage/api';
import { AppState, Platform } from 'react-native';

/** False in a build made without a server address (EAS environment variables not set yet). */
export const serverConfigured = !!(
  process.env.EXPO_PUBLIC_SUPABASE_URL && process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);
// The client cannot be created without a URL; an unconfigured build shows a notice instead.
export const serverUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://not-configured.invalid';
export const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'not-configured';

export const supabase = createStorageClient(serverUrl, publishableKey, {
  auth: {
    // AsyncStorage needs a window on web; during static rendering there is none.
    ...(Platform.OS !== 'web' || typeof window !== 'undefined' ? { storage: AsyncStorage } : {}),
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Refresh tokens only while the app is in the foreground.
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void supabase.auth.startAutoRefresh();
    else void supabase.auth.stopAutoRefresh();
  });
}
