// Scan any label to see what it is, where it is and whose it is.
import { placePath, type LabelLookup } from '@storage/api';
import { CUSTOMER_STATUS_LABELS } from '@storage/core';
import { colors, radii } from '@storage/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, Heading, Screen } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { checkLabel } from '@/lib/check-label';
import { useFeedback } from '@/lib/feedback';

type Result = { code: string; label: LabelLookup | null };

export default function Lookup() {
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback();

  async function onScan(code: string) {
    setBusy(true);
    const label = await checkLabel(code, 6000);
    setBusy(false);
    if (label?.found) feedback.ok();
    else feedback.error();
    setResult({ code, label });
  }

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Screen>
        <Heading>Look up</Heading>
        {result ? (
          <ResultCard result={result} />
        ) : (
          <Scanner prompt="Scan any label" onScan={(c) => void onScan(c)} paused={busy} />
        )}
        {result && (
          <Button label="Scan another" variant="go" onPress={() => setResult(undefined)} />
        )}
        <Button label="Back" variant="secondary" onPress={() => router.back()} />
      </Screen>
    </SafeAreaView>
  );
}

function ResultCard({ result }: { result: Result }) {
  const { code, label } = result;
  let title: string;
  const lines: string[] = [];
  const place = placePath(label?.path);
  if (label === null) {
    title = 'No signal';
    lines.push(`Label ${code}. Looking up needs a connection.`);
  } else if (!label.found) {
    title = 'Not a Storage.ai label';
    lines.push(code);
  } else if (!label.bound) {
    title = 'Blank label';
    lines.push(`${code} is not on anything yet.`);
  } else if (label.target_type === 'item') {
    title = label.title ?? 'Item';
    if (label.status) lines.push(CUSTOMER_STATUS_LABELS[label.status]);
    if (label.owner_name) lines.push(`Belongs to ${label.owner_name}`);
    lines.push(place ? `Where: ${place}` : 'Where: not in a bin, shelf or spot');
    lines.push(`Item label ${code}`);
  } else {
    title =
      `${label.target_type === 'bin' ? 'Bin' : label.target_type === 'shelf' ? 'Shelf' : label.target_type === 'spot' ? 'Spot' : 'Bag'} ${label.location_name ?? ''}`.trim();
    if (label.item_count != null)
      lines.push(`${label.item_count} ${label.item_count === 1 ? 'item' : 'items'} in it`);
    if (place) lines.push(`Where: ${place}`);
    if (label.owner_name) lines.push(`Rented by ${label.owner_name}`);
    lines.push(`Label ${code}`);
  }
  if (label?.retired) lines.push('This label was replaced. Use the new one.');
  return (
    <View
      style={{
        backgroundColor: colors.white,
        borderRadius: radii.lg,
        borderWidth: 1,
        borderColor: colors.border,
        padding: 20,
        gap: 8,
      }}
    >
      <Text style={{ fontSize: 28, fontWeight: '700', color: colors.ink }}>{title}</Text>
      {lines.map((l) => (
        <Body key={l}>{l}</Body>
      ))}
    </View>
  );
}
