// Ask for notifications once signed in, and tell the server where to send them.
import { getHostStorage, registerPushToken } from '@storage/api';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { supabase } from './supabase';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

async function register(): Promise<void> {
  if (Platform.OS === 'web' || !Device.isDevice) return;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'STOR.IST',
      importance: AndroidImportance.DEFAULT,
    });
  }
  const { status } = await Notifications.requestPermissionsAsync();
  if (status !== 'granted') return;
  // Push tokens need the EAS project id, set when the app is first built with EAS.
  const projectId: unknown =
    Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (typeof projectId !== 'string') return;
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  await registerPushToken(supabase, token, Platform.OS === 'ios' ? 'ios' : 'android');
}

/** About a visit at a host: where they store, or their own hosting when they store nowhere. */
async function openHostVisit() {
  const stays = await getHostStorage(supabase).then(
    (s) => s.stays.length,
    () => 1,
  );
  router.push(stays > 0 ? '/host-storage' : '/places/host');
}

/** Register for pushes while signed in; a tap on a notification opens what it is about. */
export function usePushNotifications(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn) return;
    register().catch(() => undefined);
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const { itemId, kind } = response.notification.request.content.data ?? {};
      if (typeof itemId === 'string')
        router.push({ pathname: '/item/[id]', params: { id: itemId } });
      else if (kind === 'host_visit') void openHostVisit();
    });
    return () => sub.remove();
  }, [signedIn]);
}
