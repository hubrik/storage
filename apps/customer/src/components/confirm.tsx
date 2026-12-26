// Asks before something that is hard to take back, in place, next to the button that was pressed.
import { radii, touch } from '@storage/ui';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

export function Confirm({
  question,
  detail,
  yes,
  no,
  busy,
  onYes,
  onNo,
}: {
  question: string;
  detail?: string;
  yes: string;
  no: string;
  busy?: boolean;
  onYes: () => void;
  onNo: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.box}>
      <Text accessibilityRole="alert" style={styles.question}>
        {question}
      </Text>
      {detail && <Text style={styles.detail}>{detail}</Text>}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ busy: !!busy, disabled: !!busy }}
        disabled={busy}
        onPress={onYes}
        style={[styles.button, styles.yes]}
      >
        {busy ? (
          <ActivityIndicator color={colors.white} />
        ) : (
          <Text style={[styles.text, { color: colors.white }]}>{yes}</Text>
        )}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !!busy }}
        disabled={busy}
        onPress={onNo}
        style={[styles.button, styles.no]}
      >
        <Text style={styles.text}>{no}</Text>
      </Pressable>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  box: {
    marginTop: 18,
    padding: 14,
    gap: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  question: { fontFamily: type.semibold, fontSize: 16, lineHeight: 22, color: colors.ink },
  detail: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  button: {
    minHeight: Math.max(touch.min, 48),
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  yes: { backgroundColor: colors.ink },
  no: { borderWidth: 1, borderColor: colors.borderStrong },
  text: { fontFamily: type.semibold, fontSize: 16, color: colors.ink },
}));
