// Filters for your own things, and the order they are in. Each choice says how many things it has, so
// that nobody picks one and finds nothing.
import { stuffChoices, toggleStuff, type Category, type StuffChoice } from '@storage/api';
import {
  ALL_STUFF,
  countStuff,
  filterStuff,
  STUFF_SORTS,
  type StuffFacts,
  type StuffFilters,
  type StuffSort,
} from '@storage/core';
import { radii, touch } from '@storage/ui';
import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LineIcon } from '@/components/line-icon';
import { Button } from '@/components/primitives';
import { Group, Pill } from '@/components/shop-filters';
import { type } from '@/lib/fonts';
import { tapped } from '@/lib/tap';
import { themedStyles, useColors } from '@/lib/theme';

export function StuffFilterSheet({
  things,
  filters,
  categories,
  owners,
  onApply,
  onClose,
}: {
  /** What the search found. */
  things: StuffFacts[];
  filters: StuffFilters;
  categories: Category[];
  /** Whose things there are, when they are not all of one. */
  owners: StuffChoice[];
  /** Also for "Clear all", which needs no second tap. */
  onApply: (filters: StuffFilters) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const [draft, setDraft] = useState(filters);
  const counts = useMemo(() => countStuff(things, draft), [things, draft]);
  const left = useMemo(() => filterStuff(things, draft).length, [things, draft]);

  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 22 }}>
          <View style={styles.top}>
            <Text accessibilityRole="header" style={styles.h1}>
              Filters
            </Text>
            <CloseButton onPress={onClose} />
          </View>
          {stuffChoices(categories, draft, owners).map(({ part, title, choices }) => {
            const shown = choices.filter(
              (c) => counts[part][c.key] || (draft[part] as string[]).includes(c.key),
            );
            if (shown.length === 0) return null;
            return (
              <Group key={part} title={title}>
                {shown.map((c) => (
                  <Pill
                    key={c.key}
                    label={c.label}
                    count={counts[part][c.key] ?? 0}
                    on={(draft[part] as string[]).includes(c.key)}
                    onPress={() => {
                      tapped();
                      setDraft((d) => toggleStuff(d, part, c.key, categories));
                    }}
                  />
                ))}
              </Group>
            );
          })}
        </ScrollView>
        <View style={styles.bottom}>
          <View style={{ flex: 1 }}>
            <Button
              label="Clear all"
              variant="secondary"
              onPress={() => onApply({ ...ALL_STUFF, group: draft.group })}
            />
          </View>
          <View style={{ flex: 2 }}>
            <Button
              label={
                left === 0 ? 'Nothing fits' : `Show ${left} ${left === 1 ? 'thing' : 'things'}`
              }
              onPress={() => onApply(draft)}
            />
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

export function SortSheet({
  value,
  onChange,
  onClose,
}: {
  value: StuffSort;
  onChange: (sort: StuffSort) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close sorting"
          onPress={onClose}
          style={[StyleSheet.absoluteFill, styles.shade]}
        />
        <SafeAreaView edges={['bottom']} style={styles.sheet}>
          <View style={styles.top}>
            <Text accessibilityRole="header" style={styles.h2}>
              Sort by
            </Text>
            <CloseButton onPress={onClose} />
          </View>
          <View accessibilityRole="radiogroup" accessibilityLabel="Sort by">
            {STUFF_SORTS.map((s) => (
              <Pressable
                key={s.key}
                accessibilityRole="radio"
                aria-checked={s.key === value}
                onPress={() => {
                  tapped();
                  onChange(s.key);
                }}
                style={styles.option}
              >
                <Text style={[styles.optionText, s.key === value && { fontFamily: type.semibold }]}>
                  {s.label}
                </Text>
                {s.key === value && <LineIcon name="check" color={colors.green} />}
              </Pressable>
            ))}
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

export function CloseButton({ onPress }: { onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Close"
      onPress={onPress}
      style={styles.close}
    >
      <LineIcon name="close" size={18} />
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => ({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  h1: { fontFamily: type.heading, fontSize: 22, lineHeight: 28, color: colors.ink },
  h2: { fontFamily: type.heading, fontSize: 22, lineHeight: 28, color: colors.ink },
  close: {
    width: touch.min,
    height: touch.min,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
  },
  bottom: {
    flexDirection: 'row',
    gap: 10,
    padding: 20,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  shade: { backgroundColor: colors.shade },
  sheet: {
    padding: 20,
    gap: 8,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    backgroundColor: colors.paper,
  },
  option: {
    minHeight: touch.min + 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  optionText: { fontFamily: type.body, fontSize: 17, color: colors.ink },
}));
