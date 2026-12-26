// Put a blank label on a bin, shelf or floor spot: pick the place, then scan its new label.
import { bindLabel, listLabelPlaces, type LabelPlace } from '@storage/api';
import { radii, touch } from '@storage/ui';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, ErrorText, Field, Heading } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { useFeedback } from '@/lib/feedback';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';

const KIND = { bin: 'Bin', shelf: 'Shelf', spot: 'Spot' } as const;

/** Database refusals are written for people; anything else is a lost connection. */
function refusal(e: unknown): string {
  const known = e && typeof e === 'object' && 'code' in e && 'message' in e && e.code;
  return known ? String(e.message) : 'No signal. Try again in a moment.';
}

export default function LabelPlaceScreen() {
  const colors = useColors();
  const [places, setPlaces] = useState<LabelPlace[]>();
  const [search, setSearch] = useState('');
  const [place, setPlace] = useState<LabelPlace>();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string>();
  const [error, setError] = useState<string>();
  const feedback = useFeedback();

  const load = useCallback(async () => {
    try {
      setPlaces(await listLabelPlaces(supabase));
      setError(undefined);
    } catch {
      setError('Could not load the bins and shelves. Check the signal and try again.');
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function onScan(code: string) {
    if (!place) return;
    setBusy(true);
    setError(undefined);
    try {
      await bindLabel(supabase, code, place.kind, place.id);
      feedback.done();
      setDone(`${KIND[place.kind]} ${place.name} is now ${code}.`);
      setPlace(undefined);
      setSearch('');
      await load();
    } catch (e) {
      feedback.error();
      setError(refusal(e));
    } finally {
      setBusy(false);
    }
  }

  const wanted = search.trim().toLowerCase();
  const shown = (places ?? []).filter((p) =>
    `${p.name} ${p.within} ${p.code ?? ''}`.toLowerCase().includes(wanted),
  );

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 14 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        {place ? (
          <>
            <Heading>{`${KIND[place.kind]} ${place.name}`}</Heading>
            <Body muted>{place.within}</Body>
            <Body>
              {place.code
                ? `Its label is ${place.code}. A new one replaces it, and the old one stops working.`
                : 'Stick a blank label on it, then scan the label.'}
            </Body>
            <Scanner
              prompt="Scan the new label"
              paused={busy}
              onScan={(code) => void onScan(code)}
            />
            {error && <ErrorText>{error}</ErrorText>}
            <Button
              label="Back to the list"
              variant="secondary"
              onPress={() => {
                setPlace(undefined);
                setError(undefined);
              }}
            />
          </>
        ) : (
          <>
            <Heading>Label a bin or shelf</Heading>
            {done && (
              <Text
                accessibilityRole="alert"
                style={{ fontSize: 18, fontWeight: '700', color: colors.green }}
              >
                {done}
              </Text>
            )}
            {error && (
              <>
                <ErrorText>{error}</ErrorText>
                <Button label="Try again" onPress={() => void load()} />
              </>
            )}
            <Field
              label="Find a bin, shelf or spot"
              value={search}
              onChangeText={setSearch}
              autoCorrect={false}
              returnKeyType="done"
            />
            {places && shown.length === 0 && (
              <Body muted>
                {places.length === 0
                  ? 'No bins, shelves or spots yet. Add them in the back office, under Locations.'
                  : 'Nothing matches.'}
              </Body>
            )}
            {shown.map((p) => (
              <Pressable
                key={p.id}
                accessibilityRole="button"
                onPress={() => {
                  setDone(undefined);
                  setError(undefined);
                  setPlace(p);
                }}
                style={{
                  minHeight: touch.staff,
                  padding: 14,
                  borderRadius: radii.md,
                  borderWidth: 2,
                  borderColor: p.code ? colors.border : colors.borderStrong,
                  backgroundColor: colors.white,
                }}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
                  <Text style={{ fontSize: 18, fontWeight: '700', color: colors.ink }}>
                    {KIND[p.kind]} {p.name}
                  </Text>
                  <Text style={{ fontSize: 15, color: p.code ? colors.muted : colors.danger }}>
                    {p.code ?? 'No label yet'}
                  </Text>
                </View>
                <Text style={{ fontSize: 15, color: colors.muted }}>{p.within}</Text>
              </Pressable>
            ))}
          </>
        )}
        <Button label="Home" variant="secondary" onPress={() => router.back()} />
      </ScrollView>
    </SafeAreaView>
  );
}
