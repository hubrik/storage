// A price: type it, or step it by $5. Null while what is typed is not a price.
import { formatCents, parsePrice, priceText } from '@storage/core';
import { radii, touch } from '@storage/ui';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

const STEP = 500;
const MIN_PRICE = 100;

export function PriceField({
  label,
  value,
  onChange,
  min = MIN_PRICE,
  max,
  big,
  optional,
  guess,
  autoFocus,
}: {
  label: string;
  value: number | null;
  onChange: (cents: number | null) => void;
  /** From Settings: a sale below it is not worth doing. */
  min?: number;
  max?: number;
  big?: boolean;
  /** It may be left empty. */
  optional?: boolean;
  /** Shown in grey while it is empty: what we think it is. */
  guess?: number | null;
  /** It was opened to be typed in. */
  autoFocus?: boolean;
}) {
  const colors = useColors();
  const styles = useStyles();
  // Kept only while typing, so "45." is not rewritten under the person's fingers.
  const [typed, setTyped] = useState<string>();

  // Something typed that is not a price is always wrong; nothing typed only when one is needed.
  const wrong = value == null && (!optional || !!typed?.trim());

  function step(by: number) {
    const next = Math.max(min, (value ?? guess ?? 0) + by);
    setTyped(undefined);
    onChange(max != null ? Math.min(max, next) : next);
  }

  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        <View style={[styles.field, wrong && { borderColor: colors.danger }]}>
          <Text style={[styles.dollar, big && styles.big]}>$</Text>
          <TextInput
            accessibilityLabel={label}
            inputMode="decimal"
            autoFocus={autoFocus}
            maxLength={7}
            selectTextOnFocus
            placeholder={guess != null ? priceText(guess) : undefined}
            placeholderTextColor={colors.muted}
            value={typed ?? (value != null ? priceText(value) : '')}
            onChangeText={(text) => {
              setTyped(text);
              onChange(parsePrice(text, min));
            }}
            onBlur={() => {
              if (value != null) setTyped(undefined);
            }}
            style={[styles.input, big && styles.big]}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Lower ${label.toLowerCase()} by $5`}
          onPress={() => step(-STEP)}
          style={styles.round}
        >
          <Text style={styles.roundText}>−</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Raise ${label.toLowerCase()} by $5`}
          onPress={() => step(STEP)}
          style={styles.round}
        >
          <Text style={styles.roundText}>+</Text>
        </Pressable>
      </View>
      {wrong && (
        <Text accessibilityRole="alert" style={styles.error}>
          Type a price of {formatCents(min)} or more.
        </Text>
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  label: { marginBottom: 6, fontFamily: type.semibold, fontSize: 14, color: colors.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  field: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingLeft: 14,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    backgroundColor: colors.white,
  },
  dollar: { fontFamily: type.heading, fontSize: 20, color: colors.ink },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 50,
    paddingLeft: 4,
    paddingRight: 10,
    fontFamily: type.heading,
    fontSize: 20,
    color: colors.ink,
  },
  big: { fontSize: 28 },
  round: {
    width: touch.min,
    height: touch.min,
    borderRadius: touch.min / 2,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundText: { fontSize: 22, color: colors.ink },
  error: { marginTop: 6, fontFamily: type.body, fontSize: 14, color: colors.danger },
}));
