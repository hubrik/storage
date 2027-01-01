// A whole place on My places, such as Home, in the green box that its floors and areas are listed under.
import { Pressable, Text, View } from 'react-native';
import { LineIcon } from '@/components/line-icon';
import { ThingPhoto, type Photo } from '@/components/thing-photo';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

export function PlaceBox({
  photo,
  label,
  detail,
  onPress,
}: {
  /** Its own. Without one there is a small house. */
  photo?: Photo;
  label: string;
  detail: string;
  onPress: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.box, pressed && { opacity: 0.85 }]}
    >
      {photo ? (
        <View style={styles.photo}>
          <ThingPhoto photo={photo} icon={24} color={colors.storedBlue} />
        </View>
      ) : (
        <LineIcon name="home" size={24} color={colors.green} />
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.detail}>{detail}</Text>
      </View>
      <LineIcon name="next" size={18} color={colors.muted} />
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => ({
  box: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: colors.greenWash,
  },
  photo: { width: 52, height: 52, overflow: 'hidden', borderRadius: 12 },
  label: { fontFamily: type.semibold, fontSize: 19, lineHeight: 25, color: colors.ink },
  detail: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
}));
