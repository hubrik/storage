// Retrieval day: what to pull, in walking order by locker and shelf.
import { getPickList, groupPickList, type PickRow } from '@storage/api';
import { colors, radii, touch } from '@storage/ui';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, ErrorText, Heading } from '@/components/primitives';
import { todayAtUnit } from '@/lib/stops';
import { supabase } from '@/lib/supabase';

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export default function PickList() {
  const today = todayAtUnit();
  const [date, setDate] = useState(today);
  const [rows, setRows] = useState<PickRow[]>([]);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      setRows(await getPickList(supabase, date));
      setError(undefined);
    } catch {
      setError('Could not load the pick list. Check the signal and try again.');
    }
  }, [date]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const left = rows.filter((r) => r.status === 'return_requested').length;

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
        <Heading>Pick list</Heading>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {[today, addDays(today, 1)].map((d, i) => (
            <Pressable
              key={d}
              accessibilityRole="button"
              accessibilityState={{ selected: date === d }}
              onPress={() => setDate(d)}
              style={{
                flex: 1,
                minHeight: touch.staff,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: radii.md,
                borderWidth: 2,
                borderColor: date === d ? colors.ink : colors.borderStrong,
                backgroundColor: date === d ? colors.ink : colors.white,
              }}
            >
              <Text
                style={{
                  fontSize: 18,
                  fontWeight: '700',
                  color: date === d ? colors.white : colors.ink,
                }}
              >
                {i === 0 ? 'Today' : 'Tomorrow'}
              </Text>
            </Pressable>
          ))}
        </View>
        {error && <ErrorText>{error}</ErrorText>}
        <Body muted>
          {rows.length === 0
            ? 'Nothing booked for collection.'
            : `${left} to pull · ${rows.length - left} on the collection shelf`}
        </Body>
        {groupPickList(rows).map((locker) => (
          <View key={locker.locker} style={{ gap: 8 }}>
            <Text style={{ fontSize: 22, fontWeight: '800', color: colors.ink }}>
              {locker.locker}
            </Text>
            {locker.shelves.map((shelf) => (
              <View key={shelf.shelf} style={{ gap: 8 }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: colors.muted }}>
                  SHELF {shelf.shelf.toUpperCase()}
                </Text>
                {shelf.rows.map((row) => {
                  const pulled = row.status !== 'return_requested';
                  return (
                    <Pressable
                      key={row.item_id}
                      accessibilityRole="button"
                      disabled={pulled}
                      onPress={() =>
                        router.push({
                          pathname: '/pick-item',
                          params: {
                            itemId: row.item_id,
                            title: row.title ?? 'Unnamed',
                            place: row.place ?? '',
                            label: row.label_code ?? '',
                          },
                        })
                      }
                      style={{
                        minHeight: touch.staff,
                        padding: 14,
                        borderRadius: radii.md,
                        borderWidth: 2,
                        borderColor: pulled ? colors.green : colors.border,
                        backgroundColor: pulled ? colors.greenTint : colors.white,
                      }}
                    >
                      <Text style={{ fontSize: 18, fontWeight: '700', color: colors.ink }}>
                        {row.title ?? 'Unnamed'}
                      </Text>
                      <Text style={{ fontSize: 15, color: colors.muted }}>
                        {row.place_kind === 'spot' ? 'Spot' : 'Bin'} {row.place} · {row.owner_name}
                        {pulled ? ' · pulled' : ''}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>
        ))}
        <Button label="Home" variant="secondary" onPress={() => router.back()} />
      </ScrollView>
    </SafeAreaView>
  );
}
