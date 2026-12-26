import { CODE_LENGTH, nextCode } from '@storage/core';
import { radii, touch } from '@storage/ui';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { themedStyles } from '@/lib/theme';

/**
 * The emailed code, shown as six boxes. Underneath is one ordinary field, so pasting, the
 * keyboard's code suggestion and screen readers work as they do anywhere else. The sixth digit
 * submits it.
 */
export function CodeField({
  label,
  value,
  onChange,
  onSubmit,
}: {
  label: string;
  value: string;
  onChange: (code: string) => void;
  onSubmit: () => void;
}) {
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  const seen = useRef(value);
  useEffect(() => {
    if (value === seen.current) return;
    seen.current = value;
    if (value.length === CODE_LENGTH) onSubmit();
  }, [value, onSubmit]);
  const active = Math.min(value.length, CODE_LENGTH - 1);
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.field}>
        {/* No maxLength: it would cut "123 456" short before the space is dropped. */}
        <TextInput
          accessibilityLabel={label}
          value={value}
          onChangeText={(text) => onChange(nextCode(value, text))}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          caretHidden
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onSubmitEditing={onSubmit}
          style={styles.input}
        />
        <View aria-hidden pointerEvents="none" style={styles.boxes}>
          {Array.from({ length: CODE_LENGTH }, (_, i) => (
            <View
              key={i}
              testID={`code-box-${i + 1}`}
              style={[styles.box, focused && i === active && styles.boxActive]}
            >
              <Text maxFontSizeMultiplier={1.4} style={styles.digit}>
                {value[i] ?? ''}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  label: { fontSize: 14, fontWeight: '600', color: colors.ink },
  field: { height: touch.staff, maxWidth: 424 },
  // Tiny, see-through text, so a tap anywhere puts the cursor after the last digit.
  input: {
    ...StyleSheet.absoluteFill,
    padding: 0,
    fontSize: 1,
    outlineColor: 'transparent',
    color: 'transparent',
    backgroundColor: 'transparent',
  },
  boxes: { ...StyleSheet.absoluteFill, flexDirection: 'row', gap: 8 },
  box: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderField,
    borderRadius: radii.sm,
    backgroundColor: colors.white,
  },
  boxActive: { borderWidth: 2, borderColor: colors.green },
  digit: { fontSize: 26, fontWeight: '600', color: colors.ink },
}));
