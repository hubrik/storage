// What kind of thing it is: the choice, opening to all of them. Fourteen at once would bury the rest.
import type { Category } from '@storage/api';
import { colors, radii, touch } from '@storage/ui';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LineIcon } from '@/components/line-icon';
import { Pill } from '@/components/shop-filters';
import { type } from '@/lib/fonts';
import { tapped } from '@/lib/tap';

const HINT = 'Choose one, to find it faster';

export function CategoryField({
  categories,
  value,
  onChange,
}: {
  categories: Category[];
  value: string | null;
  onChange: (slug: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const chosen = categories.find((c) => c.slug === value)?.name;
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.label}>Category</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Category: ${chosen ?? HINT}`}
        aria-expanded={open}
        onPress={() => setOpen(!open)}
        style={styles.box}
      >
        <Text style={[styles.text, !chosen && { color: colors.muted }]}>{chosen ?? HINT}</Text>
        <LineIcon name="down" size={18} />
      </Pressable>
      {open && (
        <View role="group" aria-label="Category" style={styles.choices}>
          {categories.map((c) => (
            <Pill
              key={c.slug}
              label={c.name}
              on={c.slug === value}
              onPress={() => {
                tapped();
                onChange(c.slug === value ? null : c.slug);
                setOpen(false);
              }}
            />
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: type.semibold, fontSize: 14, color: colors.ink },
  box: {
    minHeight: touch.min + 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  text: { fontFamily: type.body, fontSize: 16, color: colors.ink },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
