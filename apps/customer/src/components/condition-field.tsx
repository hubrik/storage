// How worn a thing is, in the four grades buyers see. The words under it say what the chosen one means.
import { conditionInfo, ITEM_CONDITIONS, type ItemCondition } from '@storage/core';

import { Text, View } from 'react-native';
import { Pill } from '@/components/shop-filters';
import { type } from '@/lib/fonts';
import { tapped } from '@/lib/tap';
import { themedStyles } from '@/lib/theme';

export function ConditionField({
  value,
  onChange,
  bare,
}: {
  value: ItemCondition | null;
  onChange: (condition: ItemCondition | null) => void;
  /** Without its name: it is on the line above. */
  bare?: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={{ gap: 8 }}>
      {!bare && <Text style={styles.label}>Condition</Text>}
      <View role="group" aria-label="Condition" style={styles.choices}>
        {ITEM_CONDITIONS.map((c) => (
          <Pill
            key={c.key}
            label={c.label}
            on={c.key === value}
            onPress={() => {
              tapped();
              onChange(c.key === value ? null : c.key);
            }}
          />
        ))}
      </View>
      {value && <Text style={styles.meaning}>{conditionInfo(value).meaning}</Text>}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  label: { fontFamily: type.semibold, fontSize: 14, color: colors.ink },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  meaning: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
}));
