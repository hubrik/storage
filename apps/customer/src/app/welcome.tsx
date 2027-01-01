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

// Organizing comes first. Our storage has one screen, the last.
const STEPS = [
  {
    title: 'Welcome to STOR.IST',
    points: [
      'See everything you own in one place, and know where it is.',
      'Tap the plus and take photos of your things. Each one gets its own page.',
      'Start small: one shelf or one closet is plenty.',
    ],
  },
  {
    title: 'A place for everything',
    points: [
      'Under Places, set up your home the way it is: rooms, lockers and boxes.',
      'Search under Stuff to see which room, locker or box something is in.',
      'Share with your family or a team, so everyone can find things.',
    ],
  },
  {
    title: 'Need more room?',
    points: [
      'We can keep things for you in our storage. Under Transfer in the menu, book a pickup or a time to drop them off.',
      'We label and photograph each thing, so you still see it here. Have it delivered or collect it when you want it back.',
      'Something you no longer need? We can sell it for you from storage.',
      'Storage is up to you. You pay for it only if you use it.',
    ],
  },
];

export default function Welcome() {
  const colors = useColors();
  const styles = useStyles();
  const { refreshProfile, open } = useSession();
  const steps = open.storage ? STEPS : STEPS.slice(0, -1);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = steps[step]!;
  const last = step === steps.length - 1;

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
        <Text style={styles.progress} accessibilityLabel={`Step ${step + 1} of ${steps.length}`}>
          {step + 1} of {steps.length}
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
