// At the counter: scan the thing, check it is the right one for the right person, then hand it over.
import {
  ActionError,
  checkHandover,
  getHandoverUnpaid,
  handOver,
  photoUrls,
  type HandoverCheck,
} from '@storage/api';
import { formatCents } from '@storage/core';
import { colors, radii } from '@storage/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, ErrorText, Heading, Screen } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { useFeedback } from '@/lib/feedback';
import { supabase } from '@/lib/supabase';

type Result = { ok: boolean; text: string };
type Checking = { code: string; thing: HandoverCheck; unpaid: number; photo?: string };

function reason(e: unknown): string {
  if (!(e instanceof ActionError)) return 'No signal. Try again in a moment.';
  return e.hint === 'not_booked' ? 'Not booked. Do not hand this over.' : e.message;
}

function bookedFor(thing: HandoverCheck): string {
  const tz = 'America/Vancouver';
  const day = new Date(thing.starts_at).toLocaleDateString('en-CA', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: tz,
  });
  const time = (iso: string) =>
    new Date(iso).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', timeZone: tz });
  return `${day}, ${time(thing.starts_at)} to ${time(thing.ends_at)}`;
}

export default function HandOver() {
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState<Checking>();
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState<string>();
  const feedback = useFeedback();

  async function onScan(code: string) {
    setBusy(true);
    setResult(undefined);
    setError(undefined);
    try {
      const [thing, unpaid] = await Promise.all([
        checkHandover(supabase, code),
        getHandoverUnpaid(supabase, code),
      ]);
      const path = thing.photo_path;
      const urls = path ? await photoUrls(supabase, [path]).catch(() => undefined) : undefined;
      feedback.ok();
      setChecking({ code, thing, unpaid, photo: path ? urls?.[path] : undefined });
    } catch (e) {
      feedback.error();
      setResult({ ok: false, text: reason(e) });
    } finally {
      setBusy(false);
    }
  }

  async function confirm({ code, thing }: Checking) {
    setBusy(true);
    setError(undefined);
    try {
      await handOver(supabase, code);
      feedback.done();
      setChecking(undefined);
      setResult({ ok: true, text: `Handed over: ${thing.title ?? code}` });
    } catch (e) {
      feedback.error();
      setError(`Not handed over yet. ${reason(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Screen>
        <Heading>Hand over</Heading>
        {checking ? (
          <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 20 }}>
            {checking.photo ? (
              <Image
                source={{ uri: checking.photo }}
                accessibilityLabel={`Photo of ${checking.thing.title ?? 'this thing'}`}
                resizeMode="cover"
                style={{ width: '100%', height: 220, borderRadius: radii.lg }}
              />
            ) : (
              <Body muted>No photo of this one.</Body>
            )}
            <Text style={{ fontSize: 26, fontWeight: '700', color: colors.ink }}>
              {checking.thing.title ?? 'Unnamed thing'}
            </Text>
            <Body>
              {checking.thing.buyer ? 'Bought by' : 'Belongs to'}{' '}
              {checking.thing.for_name ?? 'someone with no name saved'}
            </Body>
            <Body>Booked for {bookedFor(checking.thing)}</Body>
            {checking.thing.amount_due > 0 ? (
              <View
                style={{ padding: 16, borderRadius: radii.lg, backgroundColor: colors.saleTint }}
              >
                <Text style={{ fontSize: 20, fontWeight: '700', color: colors.ink }}>
                  Take {formatCents(checking.thing.amount_due)} first
                </Text>
                <Body>Facebook buyers pay when they collect.</Body>
              </View>
            ) : checking.unpaid > 0 ? (
              <View
                accessibilityRole="alert"
                style={{ padding: 16, borderRadius: radii.lg, backgroundColor: colors.saleTint }}
              >
                <Text style={{ fontSize: 20, fontWeight: '700', color: colors.ink }}>
                  Owes {formatCents(checking.unpaid)} on past bills
                </Text>
                <Body>
                  Ask them to add or change their card in the app, under Account. Check with an
                  admin before you hand it over.
                </Body>
              </View>
            ) : (
              <Body>Nothing to pay.</Body>
            )}
            {error && <ErrorText>{error}</ErrorText>}
            <Button
              label={
                checking.thing.amount_due > 0
                  ? `Paid ${formatCents(checking.thing.amount_due)}, hand over`
                  : 'Hand over'
              }
              variant="go"
              busy={busy}
              onPress={() => void confirm(checking)}
            />
            <Button
              label="Not this one"
              variant="secondary"
              onPress={() => {
                setError(undefined);
                setChecking(undefined);
              }}
            />
          </ScrollView>
        ) : (
          <>
            <Scanner
              prompt="Scan the thing's label"
              paused={busy}
              onScan={(code) => void onScan(code)}
            />
            {result && (
              <View
                accessibilityRole="alert"
                style={{
                  padding: 20,
                  borderRadius: radii.lg,
                  backgroundColor: result.ok ? colors.green : colors.danger,
                }}
              >
                <Text style={{ fontSize: 24, fontWeight: '800', color: colors.white }}>
                  {result.text}
                </Text>
              </View>
            )}
            <Button label="Home" variant="secondary" onPress={() => router.back()} />
          </>
        )}
      </Screen>
    </SafeAreaView>
  );
}
