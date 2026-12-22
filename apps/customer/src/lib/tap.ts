// A small tap you can feel when a choice changes. Never needed to understand what happened.
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

export function tapped() {
  if (Platform.OS !== 'web') void Haptics.selectionAsync().catch(() => undefined);
}
