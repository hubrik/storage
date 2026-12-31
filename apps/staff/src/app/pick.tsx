// Retrieval day: what to pull, in walking order by locker and shelf.
import { getPickList, groupPickList, pickPlace, siteLabel, type PickRow } from '@storage/api';
import { dateIn } from '@storage/core';
import { radii, touch } from '@storage/ui';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, ErrorText, Heading } from '@/components/primitives';
import { useSite } from '@/lib/site';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function Toggle({
  label,
  on,
  onPress,
  grow,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  grow?: boolean;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={{
        flex: grow ? 1 : undefined,
        minHeight: touch.staff,
        paddingHorizontal: 18,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radii.md,
        borderWidth: 2,
        borderColor: on ? colors.ink : colors.borderStrong,
        backgroundColor: on ? colors.ink : colors.white,
      }}
    >
      <Text style={{ fontSize: 18, fontWeight: '700', color: on ? colors.white : colors.ink }}>
        {label}
      </Text>
    </Pressable>
  );
}

export default function PickList() {
  const colors = useColors();
  const { sites, site, choose, failed, reload: reloadSites } = useSite();
  const [ahead, setAhead] = useState(0);
  const siteId = site?.id;
  // The day at the site, which can differ from the day where the phone is.
  const date = site && addDays(dateIn(site.timezone), ahead);
  const [rows, setRows] = useState<PickRow[]>([]);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    if (!siteId || !date) return;
    try {
      setRows(await getPickList(supabase, siteId, date));
      setError(undefined);
    } catch {
      setError('Could not load the pick list. Check the signal and try again.');
    }
  }, [siteId, date]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const left = rows.filter((r) => !r.pulled).length;

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
        <Heading>Pick list</Heading>
        {sites.length > 1 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {sites.map((s) => (
              <Toggle
                key={s.id}
                label={siteLabel(s, sites)}
                on={s.id === siteId}
                onPress={() => {
                  setRows([]);
                  choose(s.id);
                }}
              />
            ))}
          </View>
        )}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {['Today', 'Tomorrow'].map((label, days) => (
            <Toggle
              key={label}
              label={label}
              on={ahead === days}
              onPress={() => setAhead(days)}
              grow
            />
          ))}
        </View>
        {error && <ErrorText>{error}</ErrorText>}
        {failed && !site && (
          <>
            <ErrorText>Could not load your sites. Check the signal and try again.</ErrorText>
            <Button label="Try again" onPress={() => void reloadSites()} />
          </>
        )}
        <Body muted>
          {rows.length === 0
            ? 'Nothing booked for collection.'
            : `${left} to pull · ${rows.length - left} in the collection locker`}
        </Body>
        {groupPickList(rows).map((locker) => (
          <View key={locker.locker} style={{ gap: 8 }}>
            <Text style={{ fontSize: 22, fontWeight: '800', color: colors.ink }}>
              {locker.locker}
            </Text>
            {locker.shelves.map((shelf) => (
              <View key={shelf.shelf} style={{ gap: 8 }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: colors.muted }}>
                  LOCKER {shelf.shelf.toUpperCase()}
                </Text>
                {shelf.rows.map((row) => {
                  const { pulled } = row;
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
                        {pickPlace(row)} · {row.owner_name}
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
