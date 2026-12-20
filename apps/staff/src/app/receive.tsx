// Arriving pickups: scan a bin or floor spot, then each thing's label. Only this stores a thing.
import { colors } from '@storage/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, Heading, Screen } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { SyncBanner } from '@/components/sync-banner';
import { checkLabel } from '@/lib/check-label';
import { useFeedback } from '@/lib/feedback';
import { useQueue } from '@/lib/queue';

export default function Receive() {
  const [container, setContainer] = useState<{ code: string; name: string }>();
  const [count, setCount] = useState(0);
  const [last, setLast] = useState<string>();
  const [error, setError] = useState<string>();
  const queue = useQueue();
  const feedback = useFeedback();

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Screen>
        <Heading>{container ? `Into ${container.name}` : 'Receive a pickup'}</Heading>
        <SyncBanner />
        {!container ? (
          <>
            <Body>Scan the bin or floor spot the things go into.</Body>
            <Scanner
              prompt="Scan a bin or spot"
              onScan={async (code) => {
                setError(undefined);
                const label = await checkLabel(code);
                if (
                  label &&
                  (!label.found || (label.target_type !== 'bin' && label.target_type !== 'spot'))
                ) {
                  feedback.error();
                  setError('That is not a bin or floor spot.');
                  return;
                }
                feedback.ok();
                setContainer({ code, name: label?.location_name ?? code });
                setCount(0);
                setLast(undefined);
              }}
            />
          </>
        ) : (
          <>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 20, fontWeight: '700', color: colors.ink }}>
                {count} scanned in
              </Text>
              {last && <Text style={{ fontSize: 17, color: colors.green }}>Last: {last}</Text>}
            </View>
            <Scanner
              prompt="Scan each thing's label"
              onScan={(code) => {
                if (code === container.code) {
                  feedback.error();
                  setError('That is the bin. Scan the thing.');
                  return;
                }
                setError(undefined);
                queue.add({ kind: 'receive', containerCode: container.code, itemCode: code });
                feedback.ok();
                setCount((n) => n + 1);
                setLast(code);
              }}
            />
            <Button
              label={`Done with ${container.name}`}
              variant="secondary"
              onPress={() => setContainer(undefined)}
            />
          </>
        )}
        {error && (
          <Text accessibilityRole="alert" style={{ fontSize: 17, color: colors.danger }}>
            {error}
          </Text>
        )}
        <Button label="Home" variant="secondary" onPress={() => router.back()} />
      </Screen>
    </SafeAreaView>
  );
}
