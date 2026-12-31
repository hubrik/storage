// Pull one thing: make sure it has its own label, then scan the collection shelf.
import { ActionError, pullItem } from '@storage/api';

import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, Heading, Screen } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { useFeedback } from '@/lib/feedback';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';

export default function PickItem() {
  const colors = useColors();
  const params = useLocalSearchParams<{
    itemId: string;
    title: string;
    place: string;
    label: string;
  }>();
  const hasLabel = !!params.label;
  const [step, setStep] = useState<'label' | 'shelf'>('label');
  const [newLabel, setNewLabel] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const feedback = useFeedback();

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Screen>
        <Heading>{params.title}</Heading>
        <Body muted>From {params.place}</Body>
        {step === 'label' ? (
          <>
            <Body>
              {hasLabel
                ? `Find it and scan its label (${params.label}).`
                : 'It shares its bin label. Put a new label on it and scan it.'}
            </Body>
            <Scanner
              prompt={hasLabel ? 'Scan its label' : 'Scan its new label'}
              onScan={(code) => {
                if (hasLabel && code !== params.label) {
                  feedback.error();
                  setError(`That is ${code}. This thing is ${params.label}.`);
                  return;
                }
                feedback.ok();
                setError(undefined);
                if (!hasLabel) setNewLabel(code);
                setStep('shelf');
              }}
            />
          </>
        ) : (
          <>
            <Body>Put it in the collection locker and scan the locker.</Body>
            <Scanner
              prompt="Scan the collection locker"
              paused={busy}
              onScan={async (code) => {
                setBusy(true);
                try {
                  await pullItem(supabase, params.itemId, code, newLabel);
                  feedback.done();
                  router.back();
                } catch (e) {
                  feedback.error();
                  setError(
                    e instanceof ActionError ? e.message : 'No signal. Try again in a moment.',
                  );
                } finally {
                  setBusy(false);
                }
              }}
            />
          </>
        )}
        {error && (
          <Text accessibilityRole="alert" style={{ fontSize: 17, color: colors.danger }}>
            {error}
          </Text>
        )}
        <Button label="Back to the list" variant="secondary" onPress={() => router.back()} />
      </Screen>
    </SafeAreaView>
  );
}
