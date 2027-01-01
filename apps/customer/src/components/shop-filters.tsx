// Sorting and filters for the shop, on a sheet of their own. Nothing changes until "Show results".
import type { ShopResults } from '@storage/api';
import {
  conditionInfo,
  EVERYTHING,
  parseDollars,
  readShopFilters,
  SHOP_SORTS,
  SIZE_LABELS,
  type ShopFilters,
} from '@storage/core';
import { radii, touch } from '@storage/ui';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, ErrorText, Field } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

/** One choice as a pill. Pressing it again takes it off, where that makes sense. */
export function Pill({
  label,
  count,
  on,
  onPress,
}: {
  label: string;
  count?: number;
  on: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      aria-pressed={on}
      onPress={onPress}
      style={[styles.pill, on && styles.pillOn]}
    >
      <Text style={[styles.pillText, on && { color: colors.white }]}>
        {count == null ? label : `${label} (${count})`}
      </Text>
    </Pressable>
  );
}

export const toggled = <T,>(all: T[], one: T) =>
  all.includes(one) ? all.filter((x) => x !== one) : [...all, one];
const dollars = (cents?: number) => (cents == null ? '' : String(cents / 100));

export function ShopFilterSheet({
  filters,
  choices,
  onApply,
  onClose,
}: {
  filters: ShopFilters;
  choices?: ShopResults;
  onApply: (filters: ShopFilters) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const [draft, setDraft] = useState(filters);
  const [min, setMin] = useState(dollars(filters.min));
  const [max, setMax] = useState(dollars(filters.max));
  const [error, setError] = useState<string>();
  const change = (part: Partial<ShopFilters>) => setDraft((d) => ({ ...d, ...part }));

  function apply() {
    if ([min, max].some((t) => t.trim() !== '' && parseDollars(t) == null)) {
      setError('Type prices as numbers, such as 50 or 49.50.');
      return;
    }
    const price = readShopFilters({ min, max });
    onApply({ ...draft, min: price.min, max: price.max });
  }

  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 20, gap: 22 }}
          >
            <View style={styles.top}>
              <Text accessibilityRole="header" style={styles.h1}>
                Filters
              </Text>
              <Pressable accessibilityRole="button" onPress={onClose} style={styles.close}>
                <Text style={styles.pillText}>Close</Text>
              </Pressable>
            </View>
            <Group title="Sort by">
              {filters.q !== '' && (
                <Pill
                  label="Best match"
                  on={!draft.sort}
                  onPress={() => change({ sort: undefined })}
                />
              )}
              {SHOP_SORTS.map((s) => (
                <Pill
                  key={s.key}
                  label={s.label}
                  on={(draft.sort ?? (filters.q === '' ? 'newest' : undefined)) === s.key}
                  onPress={() => change({ sort: s.key })}
                />
              ))}
            </Group>
            {!!choices?.categories.length && (
              <Group title="Category">
                {choices.categories.map((c) => (
                  <Pill
                    key={c.slug}
                    label={c.name}
                    count={c.count}
                    on={draft.category === c.slug}
                    onPress={() =>
                      change({ category: draft.category === c.slug ? undefined : c.slug })
                    }
                  />
                ))}
              </Group>
            )}
            <Group title="Price, in dollars">
              <View style={{ flex: 1 }}>
                <Field label="From" value={min} onChangeText={setMin} inputMode="decimal" />
              </View>
              <View style={{ flex: 1 }}>
                <Field label="To" value={max} onChangeText={setMax} inputMode="decimal" />
              </View>
            </Group>
            {!!choices?.conditions.length && (
              <Group title="Condition">
                {choices.conditions.map((c) => (
                  <Pill
                    key={c.key}
                    label={conditionInfo(c.key).label}
                    count={c.count}
                    on={draft.conditions.includes(c.key)}
                    onPress={() => change({ conditions: toggled(draft.conditions, c.key) })}
                  />
                ))}
              </Group>
            )}
            {!!choices?.sizes.length && (
              <Group title="Size">
                {choices.sizes.map((s) => (
                  <Pill
                    key={s.key}
                    label={SIZE_LABELS[s.key]}
                    count={s.count}
                    on={draft.sizes.includes(s.key)}
                    onPress={() => change({ sizes: toggled(draft.sizes, s.key) })}
                  />
                ))}
              </Group>
            )}
            {choices && choices.cities.length > 1 && (
              <Group title="Collect in">
                <Pill
                  label="Any city"
                  on={!draft.city}
                  onPress={() => change({ city: undefined })}
                />
                {choices.cities.map((c) => (
                  <Pill
                    key={c.key}
                    label={c.key}
                    count={c.count}
                    on={draft.city === c.key}
                    onPress={() => change({ city: c.key })}
                  />
                ))}
              </Group>
            )}
          </ScrollView>
          <View style={styles.bottom}>
            {error && <ErrorText>{error}</ErrorText>}
            <Button label="Show results" onPress={apply} />
            <Button
              label="Clear all"
              variant="secondary"
              onPress={() => onApply({ ...EVERYTHING, q: filters.q })}
            />
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

/** Choices under a heading. */
export function Group({
  title,
  bare,
  children,
}: {
  title: string;
  /** The title is only read out: it can be seen already. */
  bare?: boolean;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  return (
    <View role="group" aria-label={title} style={{ gap: 10 }}>
      {!bare && <Text style={styles.title}>{title}</Text>}
      <View style={styles.row}>{children}</View>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  h1: { fontFamily: type.heading, fontSize: 22, lineHeight: 28, color: colors.ink },
  close: { minHeight: touch.min, minWidth: touch.min, justifyContent: 'center' },
  title: { fontFamily: type.semibold, fontSize: 16, color: colors.ink },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  bottom: { padding: 20, paddingTop: 12, gap: 10 },
  pill: {
    minHeight: touch.min,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: radii.pill,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  pillOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  pillText: { fontFamily: type.semibold, fontSize: 14, color: colors.ink },
}));
