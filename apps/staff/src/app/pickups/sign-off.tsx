// The customer confirms how many things the driver took.
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Body, Button, ErrorText, Field, Heading } from '@/components/primitives';
import { useFeedback } from '@/lib/feedback';
import { useQueue } from '@/lib/queue';
import { useStops } from '@/lib/stops';
import { useColors } from '@/lib/theme';

export default function SignOff() {
  const colors = useColors();
  const { pickupId } = useLocalSearchParams<{ pickupId: string }>();
  const { stops } = useStops();
  const stop = stops.find((s) => s.id === pickupId);
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();
  const queue = useQueue();
  const feedback = useFeedback();
  const count = stop?.scanned ?? 0;

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 16 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Heading>Hand the phone to the customer</Heading>
        <Text style={{ fontSize: 64, fontWeight: '800', color: colors.ink, textAlign: 'center' }}>
          {count}
        </Text>
        <Body>
          We are taking {count} {count === 1 ? 'thing' : 'things'} to the STOR.IST unit.
          {stop && stop.things.length > count
            ? ` ${stop.things.length - count} stay here for another pickup.`
            : ''}
        </Body>
        {stop && (
          <Body muted>
            {stop.things
              .filter((t) => t.scanned)
              .map((t) => t.title)
              .join(', ')}
          </Body>
        )}
        <Field
          label="Your name"
          value={name}
          onChangeText={setName}
          autoFocus
          autoComplete="name"
        />
        {error && <ErrorText>{error}</ErrorText>}
        <Button
          label={`I confirm ${count} ${count === 1 ? 'thing' : 'things'}`}
          variant="go"
          onPress={() => {
            if (!name.trim()) {
              setError('Type your name to confirm.');
              feedback.error();
              return;
            }
            if (count < 1) return;
            for (const e of queue.entries)
              if (e.failed && e.op.kind === 'sign_off' && e.op.pickupId === pickupId)
                queue.discard(e.id);
            queue.add({ kind: 'sign_off', pickupId, name: name.trim(), count });
            feedback.done();
            router.dismissTo('/pickups');
          }}
        />
        <Button label="Back" variant="secondary" onPress={() => router.back()} />
      </ScrollView>
    </SafeAreaView>
  );
}
