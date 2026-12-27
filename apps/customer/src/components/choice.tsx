// One of several answers, with a few words on what it means.
import { radii, touch } from '@storage/ui';
import { Pressable, Text, View } from 'react-native';
import { LineIcon } from '@/components/line-icon';
import { type } from '@/lib/fonts';
import { tapped } from '@/lib/tap';
import { themedStyles, useColors } from '@/lib/theme';

export function Choice({
  kind,
  on,
  label,
  detail,
  onPress,
}: {
  kind: 'radio' | 'checkbox';
  on: boolean;
  label: string;
  detail: string;
  onPress: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole={kind}
      aria-checked={on}
      onPress={() => {
        tapped();
        onPress();
      }}
      style={[styles.choice, on && styles.choiceOn]}
    >
      <View style={[styles.mark, kind === 'radio' && styles.round, on && styles.markOn]}>
        {on && <LineIcon name="check" size={14} color={colors.white} />}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.choiceLabel}>{label}</Text>
        <Text style={styles.detail}>{detail}</Text>
      </View>
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => ({
  choice: {
    minHeight: touch.min + 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  choiceOn: { borderColor: colors.green, backgroundColor: colors.greenWash },
  mark: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.borderField,
    backgroundColor: colors.white,
  },
  round: { borderRadius: 12 },
  markOn: { borderColor: colors.green, backgroundColor: colors.green },
  choiceLabel: { fontFamily: type.semibold, fontSize: 16, color: colors.ink },
  detail: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
}));
