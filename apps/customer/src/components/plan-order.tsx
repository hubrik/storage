// What someone buys with the plan, to check before Apple asks them to pay, and the terms to accept.
import { acceptAppTerms, getBusiness, getLegalDocument, type LegalDocument } from '@storage/api';
import { planOrder } from '@storage/core';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CheckRow } from '@/components/check-row';
import { LegalButton, Sheet } from '@/components/legal-button';
import { LegalText } from '@/components/legal-text';
import { Body, Button, ErrorText, Heading } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { themedStyles, useColors } from '@/lib/theme';

type Props = {
  /** For a month, as the App Store writes it. */
  price: string;
  /** Goes on to Apple. */
  onAccepted: () => void;
  onClose: () => void;
};

export function PlanOrder({ visible, ...props }: Props & { visible: boolean }) {
  return (
    <Sheet visible={visible} onClose={props.onClose}>
      <Order {...props} />
    </Sheet>
  );
}

function Order({ price, onAccepted, onClose }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const [order, setOrder] = useState<ReturnType<typeof planOrder>>();
  const [terms, setTerms] = useState<LegalDocument>();
  const [failed, setFailed] = useState(false);
  const [inBc, setInBc] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      const [seller, document] = await Promise.all([
        getBusiness(supabase),
        getLegalDocument(supabase, 'app_terms'),
      ]);
      setOrder(planOrder({ seller, price, through: 'apple' }));
      setTerms(document);
    } catch {
      setFailed(true);
    }
  }, [price]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function subscribe(version: number) {
    if (!inBc)
      return setError('For now Unlimited is only for people who live in British Columbia.');
    if (!agreed) return setError('Read the terms and tick the box first.');
    setBusy(true);
    setError(undefined);
    try {
      await acceptAppTerms(supabase, version, inBc);
      onAccepted();
    } catch (e) {
      setError(plainError(e, 'Could not save that. Check your connection and try again.'));
      setAgreed(false);
      // A newer version may be out: show that one.
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
        <Heading>Check your order</Heading>
        {order && terms ? (
          <>
            {order.map(({ label, text }) => (
              <View key={label} style={{ gap: 2 }}>
                <Text style={styles.label}>{label}</Text>
                <Body>{text}</Body>
              </View>
            ))}
            <Body>
              We email you this order with the terms. Something wrong with your name or email?
              Change it under Account first.
            </Body>
            <LegalButton kind="privacy" label="Privacy policy" />
            <Heading>App and plan terms</Heading>
            <LegalText document={terms} />
            <CheckRow
              label="I live in British Columbia"
              on={inBc}
              onPress={() => {
                setInBc(!inBc);
                setError(undefined);
              }}
            />
            <CheckRow
              label="I have read the app and plan terms and I accept them"
              on={agreed}
              onPress={() => {
                setAgreed(!agreed);
                setError(undefined);
              }}
            />
            {error && <ErrorText>{error}</ErrorText>}
            <Button
              label={`Subscribe for ${price} a month`}
              busy={busy}
              onPress={() => void subscribe(terms.version)}
            />
          </>
        ) : failed ? (
          <ErrorText>Could not open this. Check your connection and try again.</ErrorText>
        ) : (
          <ActivityIndicator color={colors.green} />
        )}
        <Button label="No thanks" variant="secondary" onPress={onClose} />
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = themedStyles((colors) => ({
  label: { fontFamily: type.semibold, fontSize: 16, lineHeight: 22, color: colors.ink },
}));
