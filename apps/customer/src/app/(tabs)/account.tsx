import {
  ActionError,
  getMyCard,
  getPayoutSummary,
  listMyStatements,
  requestPayout,
  startCardSetup,
  startPayoutOnboarding,
  type Card,
  type PayoutSummary,
  type Statement,
} from '@storage/api';
import { formatCents } from '@storage/core';
import { colors, radii } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, ErrorText, Heading, Screen } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { useSession } from '@/lib/session';
import { openStripe } from '@/lib/stripe';
import { supabase } from '@/lib/supabase';

const TZ = 'America/Vancouver';
const monthName = (period: string) =>
  new Date(`${period}T12:00:00Z`).toLocaleDateString('en-CA', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
const dayName = (iso: string) =>
  new Date(iso).toLocaleDateString('en-CA', { month: 'long', day: 'numeric', timeZone: TZ });
const brandName = (brand: string) => brand.charAt(0).toUpperCase() + brand.slice(1);

const BILL_STATUS: Record<Statement['status'], string> = {
  settled: 'Nothing to pay',
  due: 'Being charged',
  processing: 'Being charged',
  paid: 'Paid',
  failed: 'Card payment failed',
  carried_over: 'Moved to the next bill',
};

function billLine(s: Statement): string {
  const parts = [`Storage ${formatCents(s.storage)}`];
  if (s.intake) parts.push(`intake ${formatCents(s.intake)}`);
  if (s.tax) parts.push(`tax ${formatCents(s.tax)}`);
  if (s.adjustments)
    parts.push(`${s.adjustments < 0 ? 'credit' : 'other'} ${formatCents(Math.abs(s.adjustments))}`);
  if (s.carried_in) parts.push(`unpaid before ${formatCents(s.carried_in)}`);
  if (s.credit_applied) parts.push(`paid by your sales ${formatCents(s.credit_applied)}`);
  return parts.join(', ');
}

export default function Account() {
  const { profile, session } = useSession();
  const userId = session?.user.id;
  const [card, setCard] = useState<Card>(null);
  const [payouts, setPayouts] = useState<PayoutSummary | null>(null);
  const [bills, setBills] = useState<Statement[]>([]);
  const [busy, setBusy] = useState<'card' | 'payout' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      const [c, p, b] = await Promise.all([
        getMyCard(supabase, userId),
        getPayoutSummary(supabase),
        listMyStatements(supabase, userId),
      ]);
      setCard(c);
      setPayouts(p);
      setBills(b);
    } catch {
      setError('Could not load your account. Try again in a minute.');
    }
  }, [userId]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function addCard() {
    setBusy('card');
    setError(null);
    try {
      await openStripe(await startCardSetup(supabase));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open the card page.');
    } finally {
      setBusy(null);
    }
  }

  async function payOut() {
    setBusy('payout');
    setError(null);
    setNotice(null);
    try {
      if (!payouts?.bank_ready) {
        const onboarding = await startPayoutOnboarding(supabase);
        if (!onboarding.ready) {
          if (onboarding.url) await openStripe(onboarding.url);
          // Back from Stripe: is the bank account ready now?
          const again = await startPayoutOnboarding(supabase);
          if (!again.ready) {
            setNotice(
              'Stripe needs a few more details before we can pay you. Tap the button again to finish.',
            );
            await load();
            return;
          }
        }
      }
      const { amount } = await requestPayout(supabase, Crypto.randomUUID());
      setNotice(
        `Asked for ${formatCents(amount)}. We check payouts every few days and send it to your bank.`,
      );
      await load();
    } catch (e) {
      const hint = e instanceof ActionError ? e.hint : undefined;
      setError(
        hint === 'not_available_yet'
          ? 'That credit is still inside the buyer return window. Try again after it ends.'
          : e instanceof Error
            ? e.message
            : 'Could not ask for a payout.',
      );
      await load();
    } finally {
      setBusy(null);
    }
  }

  const canPayOut =
    !!payouts && !payouts.open_request && payouts.payable >= payouts.minimum && payouts.payable > 0;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView>
        <Screen>
          <Heading>Account</Heading>
          <Text style={styles.name}>{profile?.full_name ?? 'You'}</Text>
          <Body muted>{profile?.email ?? session?.user.email}</Body>
          {profile?.phone && <Body muted>{profile.phone}</Body>}
          {error && <ErrorText>{error}</ErrorText>}
          {notice && (
            <Text accessibilityRole="alert" style={styles.notice}>
              {notice}
            </Text>
          )}

          <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              Card for your bill
            </Text>
            <Body muted>
              {card
                ? `${brandName(card.brand)} ending ${card.last4}. Your monthly bill is charged here after your sales credit is used.`
                : 'No card yet. On the first of each month, what your sales do not cover is charged to your card.'}
            </Body>
            <Button
              label={card ? 'Change card' : 'Add a card'}
              variant={card ? 'secondary' : 'primary'}
              busy={busy === 'card'}
              onPress={() => void addCard()}
            />
          </View>

          {payouts && (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                Money from your sales
              </Text>
              <View style={styles.row}>
                <Text style={styles.label}>Ready to pay out</Text>
                <Text style={styles.amount}>{formatCents(payouts.payable)}</Text>
              </View>
              {payouts.pending_credit > 0 && (
                <Body muted>
                  {formatCents(payouts.pending_credit)} more from recent sales
                  {payouts.next_available_at ? ` from ${dayName(payouts.next_available_at)}` : ''},
                  once buyers can no longer return them. It already counts toward your bill.
                </Body>
              )}
              {payouts.owed > 0 && (
                <Body muted>You owe {formatCents(payouts.owed)} on your bill.</Body>
              )}
              {payouts.open_request ? (
                <Body>
                  You asked for {formatCents(payouts.open_request.amount)} on{' '}
                  {dayName(payouts.open_request.created_at)}. It is on its way.
                </Body>
              ) : canPayOut ? (
                <Button
                  label={
                    payouts.bank_ready
                      ? `Pay out ${formatCents(payouts.payable)}`
                      : 'Add your bank account to get paid'
                  }
                  busy={busy === 'payout'}
                  onPress={() => void payOut()}
                />
              ) : (
                <Body muted>
                  You can ask for a payout once {formatCents(payouts.minimum)} is ready.
                </Body>
              )}
            </View>
          )}

          <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              Past bills
            </Text>
            {bills.length === 0 && (
              <Body muted>Your first bill comes on the first of next month.</Body>
            )}
            {bills.map((s) => (
              <View key={s.id} style={styles.bill}>
                <View style={styles.row}>
                  <Text style={styles.label}>{monthName(s.period)}</Text>
                  <Text style={styles.amount}>{formatCents(s.amount_due)}</Text>
                </View>
                <Text style={[styles.small, s.status === 'failed' && { color: colors.danger }]}>
                  {BILL_STATUS[s.status]}
                  {s.status === 'failed' && s.next_attempt_at
                    ? `. We try again on ${dayName(s.next_attempt_at)}.`
                    : ''}
                </Text>
                <Text style={styles.small}>{billLine(s)}</Text>
              </View>
            ))}
          </View>

          <Body muted>
            We send a notification when something arrives, sells or is ready to collect. Your bill
            comes by email too.
          </Body>
          <Button
            label="Send us feedback"
            variant="secondary"
            onPress={() => router.push({ pathname: '/feedback', params: { from: 'Account' } })}
          />
          <Button
            label="Storage agreement"
            variant="secondary"
            onPress={() => router.push({ pathname: '/legal', params: { kind: 'agreement' } })}
          />
          <Button
            label="Privacy policy"
            variant="secondary"
            onPress={() => router.push({ pathname: '/legal', params: { kind: 'privacy' } })}
          />
          <Button
            label="Sign out"
            variant="secondary"
            onPress={() => void supabase.auth.signOut()}
          />
          <Button
            label="Delete my account"
            variant="secondary"
            onPress={() => router.push('/delete-account')}
          />
        </Screen>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  name: { fontFamily: type.semibold, fontSize: 17, color: colors.ink },
  section: {
    gap: 10,
    padding: 16,
    borderRadius: radii.lg,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sectionTitle: { fontFamily: type.bold, fontSize: 17, color: colors.ink },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 },
  label: { fontFamily: type.semibold, fontSize: 15, color: colors.ink },
  amount: { fontFamily: type.bold, fontSize: 17, color: colors.ink },
  small: { fontFamily: type.body, fontSize: 14, color: colors.muted },
  bill: { gap: 2, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },
  notice: { fontFamily: type.semibold, fontSize: 15, color: colors.green },
});
