// What can be done with a thing, three buttons in a row. Each opens its part of the page.
import { radii } from '@storage/ui';
import { Pressable, Text, View } from 'react-native';
import { LineIcon, type LineIconName } from '@/components/line-icon';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

const IN_A_ROW = 3;

export function PartButtons<K extends string>({
  parts,
  onOpen,
}: {
  parts: { key: K; label: string; icon: LineIconName }[];
  onOpen: (key: K) => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const rows = Array.from({ length: Math.ceil(parts.length / IN_A_ROW) }, (_, i) =>
    parts.slice(i * IN_A_ROW, (i + 1) * IN_A_ROW),
  );
  return (
    <View style={styles.grid}>
      {rows.map((row) => (
        <View key={row[0]?.key} style={styles.row}>
          {row.map((b) => (
            <Pressable
              key={b.key}
              accessibilityRole="button"
              onPress={() => onOpen(b.key)}
              style={({ pressed }) => [styles.button, pressed && { opacity: 0.7 }]}
            >
              <LineIcon name={b.icon} size={26} color={colors.green} />
              <Text style={styles.label}>{b.label}</Text>
            </Pressable>
          ))}
          {/* A row that is not full keeps its buttons as wide as the others. */}
          {Array.from({ length: IN_A_ROW - row.length }, (_, i) => (
            <View key={i} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  grid: { marginTop: 20, gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  button: {
    flex: 1,
    minHeight: 96,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 4,
    paddingVertical: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  label: { fontFamily: type.semibold, fontSize: 15, textAlign: 'center', color: colors.ink },
}));
