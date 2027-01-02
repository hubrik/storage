// Where a thing or a place is, in one box near the top of its page, with what can be done about that.
import { touch } from '@storage/ui';
import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { LineIcon, type LineIconName } from '@/components/line-icon';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

export function PlaceCard({
  icon = 'home',
  title,
  detail,
  more,
  side,
  onPress,
  children,
}: {
  icon?: LineIconName;
  title: string;
  /** What that place is in. */
  detail?: string;
  /** How it is there, such as for sale. */
  more?: string;
  /** One button, at the right. */
  side?: ReactNode;
  /** Opens the place. */
  onPress?: () => void;
  /** Buttons under it. */
  children?: ReactNode;
}) {
  const colors = useColors();
  const styles = useStyles();
  const words = (
    <>
      <LineIcon name={icon} size={22} color={colors.green} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.title}>{title}</Text>
        {!!detail && <Text style={styles.detail}>{detail}</Text>}
        {!!more && <Text style={styles.detail}>{more}</Text>}
      </View>
    </>
  );
  return (
    <View style={styles.card}>
      <View style={styles.top}>
        {onPress ? (
          <Pressable
            accessibilityRole="button"
            accessibilityHint="Opens this place"
            onPress={onPress}
            style={({ pressed }) => [styles.words, pressed && { opacity: 0.7 }]}
          >
            {words}
          </Pressable>
        ) : (
          <View style={styles.words}>{words}</View>
        )}
        {side}
      </View>
      {children}
    </View>
  );
}

/** Buttons next to each other, in lines of two. */
export function CardButtons({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>;
}

export function CardButton({
  icon,
  label,
  says,
  primary,
  wide,
  onPress,
}: {
  icon?: LineIconName;
  label: string;
  /** Read out in place of the label. */
  says?: string;
  primary?: boolean;
  /** Takes half of the line, or what is left of it. */
  wide?: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={says}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary && styles.primary,
        wide && { flexGrow: 1, flexBasis: '45%' },
        pressed && { opacity: 0.85 },
      ]}
    >
      {icon && <LineIcon name={icon} color={primary ? colors.white : colors.green} />}
      <Text style={[styles.buttonText, primary && { color: colors.white }]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => ({
  card: { padding: 16, gap: 12, borderRadius: 16, backgroundColor: colors.greenWash },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  // As high with one line as with two: what its place is in comes a moment later.
  words: {
    flex: 1,
    minWidth: 0,
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  title: { fontFamily: type.semibold, fontSize: 17, lineHeight: 23, color: colors.ink },
  detail: { fontFamily: type.body, fontSize: 15, lineHeight: 21, color: colors.muted },
  button: {
    minHeight: touch.min + 4,
    minWidth: 76,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  primary: { borderColor: colors.green, backgroundColor: colors.green },
  buttonText: {
    flexShrink: 1,
    fontFamily: type.semibold,
    fontSize: 16,
    lineHeight: 22,
    textAlign: 'center',
    color: colors.ink,
  },
}));
