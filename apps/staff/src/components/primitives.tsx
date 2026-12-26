import { radii, touch } from '@storage/ui';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';
import { themedStyles, useColors } from '@/lib/theme';

export function Screen({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.screen}>{children}</View>;
}

export function Heading({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return (
    <Text accessibilityRole="header" style={styles.heading}>
      {children}
    </Text>
  );
}

export function Body({ children, muted }: { children: ReactNode; muted?: boolean }) {
  const styles = useStyles();
  return <Text style={[styles.body, muted && styles.muted]}>{children}</Text>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return (
    <Text accessibilityRole="alert" style={styles.error}>
      {children}
    </Text>
  );
}

/** What came of pressing a button, shown right under it. */
export function Outcome({ text, ok }: { text: string; ok?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Text accessibilityRole="alert" style={[styles.error, ok && { color: colors.green }]}>
      {text}
    </Text>
  );
}

export function Card({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.card}>{children}</View>;
}

export function Subheading({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return (
    <Text accessibilityRole="header" style={styles.subheading}>
      {children}
    </Text>
  );
}

/** A name on the left and its value on the right. */
export function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Text style={[styles.body, { flexShrink: 1 }, strong && styles.strong]}>{label}</Text>
      <Text
        style={[
          styles.body,
          { textAlign: 'right', flexShrink: 0, maxWidth: '78%' },
          strong && styles.strong,
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

export function Button({
  label,
  onPress,
  busy,
  variant = 'primary',
}: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  variant?: 'primary' | 'secondary' | 'go';
}) {
  const colors = useColors();
  const styles = useStyles();
  const primary = variant !== 'secondary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy: !!busy, disabled: !!busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        variant === 'go'
          ? styles.buttonGo
          : primary
            ? styles.buttonPrimary
            : styles.buttonSecondary,
        pressed && { opacity: 0.85 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={variant === 'secondary' ? colors.ink : colors.white} />
      ) : (
        <Text style={[styles.buttonText, variant === 'secondary' && { color: colors.ink }]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function Field({ label, style, ...props }: TextInputProps & { label: string }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        style={[styles.input, style]}
        {...props}
      />
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.paper, padding: 20, gap: 16 },
  heading: { fontSize: 32, fontWeight: '700', color: colors.ink },
  body: { fontSize: 16, lineHeight: 23, color: colors.ink },
  muted: { color: colors.muted },
  error: { fontSize: 15, color: colors.danger },
  subheading: { fontSize: 20, fontWeight: '700', color: colors.ink, marginTop: 8 },
  strong: { fontWeight: '700' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 16 },
  card: {
    padding: 16,
    gap: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink },
  input: {
    minHeight: touch.staff,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    fontSize: 17,
    backgroundColor: colors.white,
    color: colors.ink,
  },
  button: {
    minHeight: touch.staff,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  buttonPrimary: { backgroundColor: colors.ink },
  buttonSecondary: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  buttonGo: { backgroundColor: colors.green },
  buttonText: { fontSize: 18, fontWeight: '700', color: colors.white },
}));
