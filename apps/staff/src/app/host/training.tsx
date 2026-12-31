// The training, one page at a time.
import { finishHostTraining } from '@storage/api';
import { HOST_TRAINING } from '@storage/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { HostScreen } from '@/components/host-screen';
import { Body, Button, Card, ErrorText } from '@/components/primitives';
import { useFeedback } from '@/lib/feedback';
import { refusal } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';

export default function TrainingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const feedback = useFeedback();
  const [nr, setNr] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const page = HOST_TRAINING[nr]!;
  const last = nr === HOST_TRAINING.length - 1;

  async function finish() {
    setBusy(true);
    setError(undefined);
    try {
      await finishHostTraining(supabase, id);
      feedback.done();
      router.back();
    } catch (e) {
      feedback.error();
      setError(refusal(e));
      setBusy(false);
    }
  }

  return (
    <HostScreen title={page.title} onBack={() => (nr ? setNr(nr - 1) : router.back())}>
      <Body muted>{`${nr + 1} of ${HOST_TRAINING.length}`}</Body>
      <Card>
        {page.points.map((point) => (
          <Body key={point}>{point}</Body>
        ))}
      </Card>
      {error && <ErrorText>{error}</ErrorText>}
      <Button
        label={last ? 'I have read it all' : 'Next'}
        variant="go"
        busy={busy}
        onPress={() => (last ? void finish() : setNr(nr + 1))}
      />
    </HostScreen>
  );
}
