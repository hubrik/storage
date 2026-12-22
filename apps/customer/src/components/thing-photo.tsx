// A thing's photo filling its tile, or a box in the colour of its group. Kept on the phone after the
// first time: the link to a private photo changes every hour, so it is remembered by its path.
import { Image } from 'expo-image';
import { StyleSheet } from 'react-native';
import { BoxIcon } from '@/components/item-icon';

export type Photo = { url: string; path?: string };

export function ThingPhoto({ photo, icon, color }: { photo?: Photo; icon: number; color: string }) {
  if (!photo) return <BoxIcon size={icon} color={color} />;
  const key = photo.path ?? photo.url;
  return (
    <Image
      source={{ uri: photo.url, cacheKey: key }}
      recyclingKey={key}
      transition={{ duration: 180, skipOnCacheHit: 'memory' }}
      cachePolicy="memory-disk"
      contentFit="cover"
      // The name is written next to it. Not `alt`: on the web expo-image leaves that out.
      accessible={false}
      accessibilityLabel=""
      style={StyleSheet.absoluteFill}
    />
  );
}
