import { finishOnboarding } from '@storage/api';
import { radii } from '@storage/ui';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Logo } from '@/components/logo';
import { Body, Button, ErrorText, Heading } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { themedStyles, useColors } from '@/lib/theme';

const STEPS = [
  {
    title: 'Welcome to STOR.IST',
    points: [
      'Book a pickup and list what we are collecting. A driver comes to your door.',
      'We label and photograph everything, and keep it safe in our storage.',
      'Every thing you store shows here, with its photo.',
    ],
  },
  {
    title: 'Sell what you no longer need',
    points: [
      'Tap a thing, choose Sell, and set your price and the lowest price you would take.',
      'We list it in our shop and elsewhere, and hand it to the buyer.',
      'Your share comes off your bill straight away. Once the buyer can no longer return it, you can have it paid to your bank.',
    ],
  },
  {
    title: 'Bring things home any time',
    points: [
      'Tap Bring home and pick a time to collect it.',
      'Your bill comes once a month and is charged to your card. Add a card under Money.',
      'We will send a notification when things arrive, sell or are ready to collect.',
    ],
  },
];

export default function Welcome() {
  const colors = useColors();
  const styles = useStyles();
  const { refreshProfile } = useSession();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = STEPS[step]!;
  const last = step === STEPS.length - 1;

  async function finish() {
    setBusy(true);
    setError(null);
    try {
      await finishOnboarding(supabase);
      await refreshProfile();
    } catch {
      setError('Could not continue. Check your connection and try again.');
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView contentContainerStyle={styles.page}>
        <Text style={styles.progress} accessibilityLabel={`Step ${step + 1} of ${STEPS.length}`}>
          {step + 1} of {STEPS.length}
        </Text>
        {step === 0 && <Logo decorative />}
        <Heading>{current.title}</Heading>
        <View style={styles.card}>
          {current.points.map((p) => (
            <View key={p} style={styles.point}>
              <View style={styles.dot} />
              <Body>{p}</Body>
            </View>
          ))}
        </View>
        {error && <ErrorText>{error}</ErrorText>}
        <Button
          label={last ? 'Get started' : 'Next'}
          busy={busy}
          onPress={last ? finish : () => setStep(step + 1)}
        />
        {step > 0 && <Button label="Back" variant="secondary" onPress={() => setStep(step - 1)} />}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = themedStyles((colors) => ({
  page: { padding: 24, gap: 20, maxWidth: 560, width: '100%', alignSelf: 'center' },
  progress: { fontFamily: type.semibold, color: colors.muted, fontSize: 14 },
  card: {
    backgroundColor: colors.white,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
    gap: 16,
  },
  point: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.green, marginTop: 8 },
}));
