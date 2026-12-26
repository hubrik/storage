import AsyncStorage from '@react-native-async-storage/async-storage';
import { createStorageClient } from '@storage/api';
import answers from './fixtures.json';
import { AppState, Platform } from 'react-native';

/** False in a build made without a server address (EAS environment variables not set yet). */
export const serverConfigured = !!(
  process.env.EXPO_PUBLIC_SUPABASE_URL && process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);
// The client cannot be created without a URL; an unconfigured build shows a notice instead.
export const serverUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://not-configured.invalid';
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'not-configured';

// THROWAWAY BRANCH: made-up answers, so that nothing leaves the simulator.
const fake: typeof fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : (input as Request).url);
  const found = (answers as Record<string, string>)[
    `${init?.method ?? 'GET'} ${url.pathname}${url.pathname.endsWith('/profiles') && url.search.includes('own_places') ? '?own' : ''}`
  ];
  return new Response(found ?? '[]', { status: 200, headers: { 'content-type': 'application/json' } });
};
export const supabase = createStorageClient(serverUrl, key, {
  global: { fetch: fake },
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
