// A line that opens another screen: an icon or photo, a name, and a few words under it.
import { radii } from '@storage/ui';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, Text, View, type ViewProps } from 'react-native';
import { LineIcon } from '@/components/line-icon';
import { ThingPhoto, type Photo } from '@/components/thing-photo';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

export function LinkRow({
  icon,
  photo,
  picture,
  label,
  detail,
  mark,
  indent = 0,
  flat,
  onPress,
  ...access
}: {
  icon?: ComponentProps<typeof LineIcon>['name'];
  /** Of a thing: its photo, or a box when it has none. */
  photo?: Photo | null;
  /** In place of those: what a place looks like (`PlaceTile`). */
  picture?: ReactNode;
  label: string;
  detail?: string;
  /** Something to do about it, in orange. */
  mark?: string;
  /** How deep it is in a list of places in places. */
  indent?: number;
  /** A line in a list, and not a box of its own. */
  flat?: boolean;
  onPress: () => void;
} & Pick<ViewProps, 'accessibilityActions' | 'onAccessibilityAction'>) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      {...access}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        flat && styles.flat,
        { marginLeft: indent * 18 },
        pressed && { opacity: 0.85 },
      ]}
    >
      {icon && <LineIcon name={icon} color={colors.green} />}
      {photo !== undefined && (
        <View style={[styles.photo, flat && styles.larger]}>
          <ThingPhoto photo={photo ?? undefined} icon={24} color={colors.storedBlue} />
        </View>
      )}
      {picture}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.label}>{label}</Text>
        {!!detail && <Text style={styles.detail}>{detail}</Text>}
        {!!mark && <Text style={styles.mark}>{mark}</Text>}
      </View>
      <LineIcon name="next" size={18} color={colors.muted} />
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => ({
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  flat: {
    paddingHorizontal: 0,
    borderWidth: 0,
    borderBottomWidth: 1,
    borderRadius: 0,
    backgroundColor: 'transparent',
  },
  photo: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: radii.sm,
    backgroundColor: colors.storedTint,
  },
  larger: { width: 52, height: 52, borderRadius: 12 },
  label: { fontFamily: type.semibold, fontSize: 16, lineHeight: 22, color: colors.ink },
  detail: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  mark: { fontFamily: type.semibold, fontSize: 14, lineHeight: 20, color: colors.saleOrange },
}));
