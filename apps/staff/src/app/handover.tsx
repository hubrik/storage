// At the counter: scan the thing. Only booked things go out.
import { ActionError, handOver } from '@storage/api';
import { colors, radii } from '@storage/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Heading, Screen } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { useFeedback } from '@/lib/feedback';
import { supabase } from '@/lib/supabase';

type Result = { ok: boolean; text: string };

export default function HandOver() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>();
  const feedback = useFeedback();

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Screen>
        <Heading>Hand over</Heading>
        <Scanner
          prompt="Scan the thing's label"
          paused={busy}
          onScan={async (code) => {
            setBusy(true);
            try {
              const item = await handOver(supabase, code);
              feedback.done();
              setResult({ ok: true, text: `Hand it over: ${item.title ?? code}` });
            } catch (e) {
              feedback.error();
              setResult({
                ok: false,
                text:
                  e instanceof ActionError
                    ? e.hint === 'not_booked'
                      ? 'Not booked. Do not hand this over.'
                      : e.message
                    : 'No signal. Try again in a moment.',
              });
            } finally {
              setBusy(false);
            }
          }}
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
      </Screen>
    </SafeAreaView>
  );
}
