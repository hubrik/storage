// What I got done, counted from my own scans, next to the same number of days before.
import { getActivity, type Activity } from '@storage/api';
import { addDays, dateIn, formatMinutes, OFFICE_TZ } from '@storage/core';
import { radii } from '@storage/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, Heading, Outcome, Screen } from '@/components/primitives';
import { useLoad } from '@/lib/load';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { themedStyles, useColors } from '@/lib/theme';

const RANGES = [
  { days: 1, label: 'Today', before: 'yesterday' },
  { days: 7, label: '7 days', before: 'the 7 days before' },
  { days: 30, label: '30 days', before: 'the 30 days before' },
] as const;

const count = (n: number) => n.toLocaleString('en-CA');
const TILES: { key: keyof Activity; label: string; show: (n: number) => string }[] = [
  { key: 'minutes', label: 'Time worked', show: formatMinutes },
  { key: 'pickups', label: 'Pickups done', show: count },
  { key: 'stored', label: 'Things put in storage', show: count },
  { key: 'moved', label: 'Moves', show: count },
  { key: 'handed_over', label: 'Things handed over', show: count },
  { key: 'answered', label: 'Questions answered', show: count },
];

function change(now: number, before: number, show: (n: number) => string, name: string): string {
  if (now === before) return `Same as ${name}`;
  return `${show(Math.abs(now - before))} ${now > before ? 'more' : 'less'} than ${name}`;
}

export default function MyWork() {
  const colors = useColors();
  const styles = useStyles();
  const { profile } = useSession();
  const id = profile?.id;
  const [range, setRange] = useState<(typeof RANGES)[number]>(RANGES[1]);
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      if (!id) return null;
      const today = dateIn(OFFICE_TZ);
      const from = addDays(today, 1 - range.days);
      const [now, before] = await Promise.all([
        getActivity(supabase, id, from, today),
        getActivity(supabase, id, addDays(from, -range.days), addDays(from, -1)),
      ]);
      return { now, before };
    }, [id, range]),
  );
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }}>
        <Screen>
          <Heading>My work</Heading>
          <View style={styles.ranges}>
            {RANGES.map((r) => {
              const selected = r.days === range.days;
              return (
                <Pressable
                  key={r.days}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setRange(r)}
                  style={[styles.range, selected && { backgroundColor: colors.ink }]}
                >
                  <Text style={[styles.rangeText, selected && { color: colors.white }]}>
                    {r.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {error && (
            <>
              <Outcome text={error} />
              <Button label="Try again" variant="secondary" onPress={reload} />
            </>
          )}
          {!data && !error && <ActivityIndicator color={colors.green} />}
          {data && (
            <View style={styles.tiles}>
              {TILES.map((t) => (
                <View key={t.key} style={styles.tile}>
                  <Text style={styles.label}>{t.label}</Text>
                  <Text style={styles.value}>{t.show(data.now[t.key])}</Text>
                  <Text style={styles.label}>
                    {change(data.now[t.key], data.before[t.key], t.show, range.before)}
                  </Text>
                </View>
              ))}
            </View>
          )}
          <Body muted>Counted from your scans. Ones still waiting to send are not in yet.</Body>
          <Button label="Back" variant="secondary" onPress={() => router.back()} />
        </Screen>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = themedStyles((colors) => ({
  ranges: { flexDirection: 'row', gap: 10 },
  range: {
    flex: 1,
    minHeight: 64,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderField,
    backgroundColor: colors.white,
  },
  rangeText: { fontSize: 17, fontWeight: '700', color: colors.ink },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    padding: 14,
    gap: 4,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  label: { fontSize: 14, lineHeight: 19, color: colors.muted },
  value: { fontSize: 24, fontWeight: '700', color: colors.ink },
}));
