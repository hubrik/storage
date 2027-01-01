// Its category, and which kind within that: the choice, opening to all of them. Fifteen at once
// would bury the rest.
import type { Category } from '@storage/api';
import { radii, touch } from '@storage/ui';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { LineIcon } from '@/components/line-icon';
import { Pill } from '@/components/shop-filters';
import { type } from '@/lib/fonts';
import { tapped } from '@/lib/tap';
import { themedStyles, useColors } from '@/lib/theme';

const HINT = 'Choose one, to find it faster';

type Chosen = { category: string | null; kind: string | null };

/** All of them. Pressing the chosen one takes it off. */
export function CategoryChoices({
  categories,
  value,
  onChange,
}: {
  categories: Category[];
  value: string | null;
  onChange: (next: Chosen) => void;
}) {
  const styles = useStyles();
  return (
    <View role="group" aria-label="Category" style={styles.choices}>
      {categories.map((c) => (
        <Pill
          key={c.slug}
          label={c.name}
          on={c.slug === value}
          onPress={() => {
            tapped();
            onChange({ category: c.slug === value ? null : c.slug, kind: null });
          }}
        />
      ))}
    </View>
  );
}

/** The kinds within its category, if that has any. */
export function KindChoices({
  category,
  kind,
  onChange,
}: {
  category?: Category;
  kind: string | null;
  onChange: (next: Chosen) => void;
}) {
  const styles = useStyles();
  if (!category?.kinds.length) return null;
  return (
    <View role="group" aria-label="Kind" style={styles.choices}>
      {category.kinds.map((k) => (
        <Pill
          key={k.slug}
          label={k.name}
          on={k.slug === kind}
          onPress={() => {
            tapped();
            onChange({ category: category.slug, kind: k.slug === kind ? null : k.slug });
          }}
        />
      ))}
    </View>
  );
}

export function CategoryField({
  categories,
  value,
  kind,
  onChange,
}: {
  categories: Category[];
  value: string | null;
  kind: string | null;
  onChange: (next: Chosen) => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const chosen = categories.find((c) => c.slug === value);
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.label}>Category</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Category: ${chosen?.name ?? HINT}`}
        aria-expanded={open}
        onPress={() => setOpen(!open)}
        style={styles.box}
      >
        <Text style={[styles.text, !chosen && { color: colors.muted }]}>
          {chosen?.name ?? HINT}
        </Text>
        <LineIcon name="down" size={18} />
      </Pressable>
      {open && (
        <CategoryChoices
          categories={categories}
          value={value}
          onChange={(next) => {
            onChange(next);
            setOpen(false);
          }}
        />
      )}
      {!open && <KindChoices category={chosen} kind={kind} onChange={onChange} />}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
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
}));
