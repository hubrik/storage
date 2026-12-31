// Scan any label to see what it is, where it is and whose it is. A bin also lists what is in it.
import { placePath, type LabelLookup } from '@storage/api';
import { CUSTOMER_STATUS_LABELS } from '@storage/core';
import { radii } from '@storage/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PlaceContents } from '@/components/place-contents';
import { PlaceDetails } from '@/components/place-details';
import { holderKind } from '@/components/place-picker';
import { Body, Button, Heading, Screen } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { checkLabel } from '@/lib/check-label';
import { useFeedback } from '@/lib/feedback';
import { useColors } from '@/lib/theme';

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

  if (!result)
    return (
      <SafeAreaView style={{ flex: 1 }}>
        <Screen>
          <Heading>Look up</Heading>
          <Scanner prompt="Scan any label" onScan={(c) => void onScan(c)} paused={busy} />
          <Button label="Back" variant="secondary" onPress={() => router.back()} />
        </Screen>
      </SafeAreaView>
    );

  const { label } = result;
  const itemId = label?.item_id;
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <Heading>Look up</Heading>
        <ResultCard result={result} />
        {itemId && !label.retired && (
          <Button
            label="Open it"
            onPress={() => router.push({ pathname: '/thing', params: { id: itemId } })}
          />
        )}
        {label && holderKind(label) && label.target_id && (
          <PlaceDetails id={label.target_id} name={label.location_name ?? result.code} />
        )}
        {label && holderKind(label) && label.target_id && (
          <PlaceContents
            id={label.target_id}
            kind={holderKind(label)!}
            name={label.location_name ?? result.code}
            code={label.retired ? undefined : result.code}
          />
        )}
        <Button label="Scan another" variant="go" onPress={() => setResult(undefined)} />
        <Button label="Back" variant="secondary" onPress={() => router.back()} />
      </ScrollView>
    </SafeAreaView>
  );
}

function ResultCard({ result }: { result: Result }) {
  const colors = useColors();
  const { code, label } = result;
  let title: string;
  const lines: string[] = [];
  const place = placePath(label?.path);
  if (label === null) {
    title = 'No signal';
    lines.push(`Label ${code}. Looking up needs a connection.`);
  } else if (!label.found) {
    title = 'Not a STOR.IST label';
    lines.push(code);
  } else if (!label.bound) {
    title = 'Blank label';
    lines.push(`${code} is not on anything yet.`);
  } else if (label.target_type === 'item') {
    title = label.title ?? 'Item';
    if (label.status) lines.push(CUSTOMER_STATUS_LABELS[label.status]);
    if (label.owner_name) lines.push(`Belongs to ${label.owner_name}`);
    lines.push(place ? `Where: ${place}` : 'Where: not in a bin, locker or spot');
    lines.push(`Item label ${code}`);
  } else {
    title =
      `${label.target_type === 'bin' ? 'Bin' : label.target_type === 'shelf' ? 'Locker' : label.target_type === 'spot' ? 'Spot' : 'Bag'} ${label.location_name ?? ''}`.trim();
    if (label.item_count != null && !holderKind(label))
      lines.push(`${label.item_count} ${label.item_count === 1 ? 'item' : 'items'} in it`);
    if (place) lines.push(`Where: ${place}`);
    if (label.owner_name && !holderKind(label)) lines.push(`Rented by ${label.owner_name}`);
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
