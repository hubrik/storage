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
import { LineIcon, type LineIconName } from '@/components/line-icon';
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

/** What came of pressing a button, in a box right under it. */
export function Outcome({ text, ok }: { text: string; ok?: boolean }) {
  const styles = useStyles();
  return (
    <Text accessibilityRole="alert" style={[styles.outcome, ok && styles.outcomeOk]}>
      {text}
    </Text>
  );
}

export function Button({
  label,
  onPress,
  busy,
  disabled,
  variant = 'primary',
  icon,
  expanded,
}: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  /** Greyed out: it is there, but cannot be pressed now. */
  disabled?: boolean;
  variant?: 'primary' | 'secondary';
  /** In front of the label. */
  icon?: LineIconName;
  /** It opens a menu right under it, with an arrow that says so, and this is whether it is open. */
  expanded?: boolean;
}) {
  const colors = useColors();
  const styles = useStyles();
  const primary = variant === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy: !!busy, disabled: !!busy || !!disabled }}
      aria-expanded={expanded}
      disabled={busy || disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary ? styles.buttonPrimary : styles.buttonSecondary,
        disabled && styles.buttonDisabled,
        pressed && { opacity: 0.85 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={primary ? colors.white : colors.ink} />
      ) : (
        <View style={styles.buttonRow}>
          {icon && (
            <LineIcon
              name={icon}
              color={disabled ? colors.muted : primary ? colors.white : colors.ink}
            />
          )}
          <Text
            style={[styles.buttonText, !primary && { color: colors.ink }, disabled && styles.muted]}
          >
            {label}
          </Text>
          {expanded !== undefined && (
            <LineIcon name={expanded ? 'up' : 'down'} color={primary ? colors.white : colors.ink} />
          )}
        </View>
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
  heading: { fontSize: 24, fontWeight: '700', color: colors.ink },
  body: { fontSize: 16, lineHeight: 23, color: colors.ink },
  muted: { color: colors.muted },
  error: { fontSize: 15, color: colors.danger },
  outcome: {
    padding: 14,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.danger,
    backgroundColor: colors.dangerTint,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    color: colors.danger,
    overflow: 'hidden',
  },
  outcomeOk: {
    borderColor: colors.green,
    backgroundColor: colors.greenTint,
    color: colors.greenDark,
  },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink },
  input: {
    minHeight: touch.min + 8,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    fontSize: 17,
    backgroundColor: colors.white,
    color: colors.ink,
  },
  button: {
    minHeight: 52,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  buttonRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  buttonPrimary: { backgroundColor: colors.ink },
  buttonSecondary: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  buttonDisabled: { backgroundColor: colors.border, borderWidth: 0 },
  buttonText: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
    color: colors.white,
  },
}));
