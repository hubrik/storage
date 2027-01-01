// A thing's photo filling its tile, or a box in the colour of its group. Kept on the phone after the
// first time: the link to a private photo changes every hour, so it is remembered by its path.
import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { BoxIcon } from '@/components/item-icon';

export type Photo = { url: string; path?: string };

type Props = { photo?: Photo; icon: number; color: string };

/** Never what is pressed itself: a photo that takes the icon's place halfway a tap would lose the tap. */
export function ThingPhoto(props: Props) {
  return (
    <View pointerEvents="none" style={styles.fill}>
      <PhotoOrIcon {...props} />
    </View>
  );
}

function PhotoOrIcon({ photo, icon, color }: Props) {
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

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
});
