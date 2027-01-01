// One line about a thing: its name and what it is. Tapping it opens the way to change it, right there.
import { radii, touch } from '@storage/ui';
import type { ReactNode } from 'react';
import { Pressable, Text, TextInput, View, type TextInputProps } from 'react-native';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

/** How far the page is from the edge of the screen: a line goes all the way. */
const EDGE = 20;

export function FactLine({
  label,
  value,
  open,
  onPress,
  children,
}: {
  label: string;
  value?: string | null;
  open?: boolean;
  /** Opens or closes it. Without it, it can only be read. */
  onPress?: () => void;
  /** What is in it while it is open. */
  children?: ReactNode;
}) {
  const styles = useStyles();
  const line = (
    <>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, !value && styles.add]}>{value || 'Add'}</Text>
    </>
  );
  return (
    <View style={[styles.box, open && styles.open]}>
      {onPress ? (
        <Pressable
          accessibilityRole="button"
          aria-expanded={!!open}
          onPress={onPress}
          style={({ pressed }) => [styles.line, pressed && { opacity: 0.7 }]}
        >
          {line}
        </Pressable>
      ) : (
        <View style={styles.line}>{line}</View>
      )}
      {open && <View style={styles.editor}>{children}</View>}
    </View>
  );
}

/** The end of what is open: close it, and whether it is saved. */
export function DoneLine({ status, onDone }: { status?: ReactNode; onDone: () => void }) {
  const styles = useStyles();
  return (
    <View style={styles.end}>
      <Pressable
        accessibilityRole="button"
        onPress={onDone}
        style={({ pressed }) => [styles.done, pressed && { opacity: 0.85 }]}
      >
        <Text style={styles.doneText}>Done</Text>
      </Pressable>
      <View style={{ flex: 1, minWidth: 0 }}>{status}</View>
    </View>
  );
}

export function FactInput({
  label,
  showLabel,
  multiline,
  ...props
}: TextInputProps & {
  label: string;
  /** When there are two under one line. */
  showLabel?: boolean;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={{ gap: 6 }}>
      {showLabel && <Text style={styles.inputLabel}>{label}</Text>}
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        multiline={multiline}
        style={[styles.input, multiline && styles.tall]}
        {...props}
      />
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  box: {
    marginHorizontal: -EDGE,
    paddingHorizontal: EDGE,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  open: { backgroundColor: colors.greenWash },
  line: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 12,
  },
  label: { width: 128, fontFamily: type.body, fontSize: 15, lineHeight: 24, color: colors.muted },
  value: { flex: 1, fontFamily: type.body, fontSize: 16, lineHeight: 24, color: colors.ink },
  add: { fontFamily: type.bold, color: colors.green },
  editor: { paddingBottom: 16, gap: 12 },
  end: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  done: {
    minHeight: touch.min,
    justifyContent: 'center',
    paddingHorizontal: 20,
    borderRadius: 14,
    backgroundColor: colors.green,
  },
  doneText: { fontFamily: type.semibold, fontSize: 15, color: colors.white },
  inputLabel: { fontFamily: type.semibold, fontSize: 14, color: colors.ink },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    fontFamily: type.body,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.white,
  },
  tall: { minHeight: 96, paddingTop: 12, textAlignVertical: 'top' },
}));
