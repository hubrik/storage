// One of several things to pick, with a box to tick.
import { radii } from '@storage/ui';
import { Pressable, Text, View } from 'react-native';
import { LineIcon } from '@/components/line-icon';
import { ThingPhoto, type Photo } from '@/components/thing-photo';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

export function CheckRow({
  photo,
  label,
  detail,
  more,
  on,
  onPress,
}: {
  /** Of a thing: its photo, or a box when it has none. */
  photo?: Photo | null;
  label: string;
  detail?: string;
  more?: string;
  on: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={detail ? `${label}: ${detail}` : label}
      aria-checked={on}
      onPress={onPress}
      style={[styles.row, on && styles.rowOn]}
    >
      <View style={[styles.box, on && styles.boxOn]}>
        {on && <LineIcon name="check" size={18} color={colors.white} />}
      </View>
      {photo !== undefined && (
        <View style={styles.photo}>
          <ThingPhoto photo={photo ?? undefined} icon={24} color={colors.storedBlue} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={styles.name}>{label}</Text>
        {!!detail && <Text style={styles.small}>{detail}</Text>}
        {!!more && <Text style={styles.small}>{more}</Text>}
      </View>
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => ({
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  rowOn: { borderColor: colors.green, backgroundColor: colors.greenTint },
  box: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  boxOn: { borderColor: colors.green, backgroundColor: colors.green },
  photo: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: radii.sm,
    backgroundColor: colors.storedTint,
  },
  name: { fontFamily: type.semibold, fontSize: 16, lineHeight: 22, color: colors.ink },
  small: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
}));
