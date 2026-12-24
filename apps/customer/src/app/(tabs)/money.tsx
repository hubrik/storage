// Money: this month's bill, the card it is charged to, money from sales, and past bills.
import {
  ActionError,
  getMyBill,
  getMyCard,
  getPayoutSummary,
  listMyStatements,
  requestPayout,
  startCardSetup,
  startPayoutOnboarding,
  type BillPreview,
  type Card,
  type PayoutSummary,
  type Statement,
} from '@storage/api';
import { formatCents, OFFICE_TZ } from '@storage/core';
import { colors, radii } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BillCard } from '@/components/bill-card';
import { Body, Button, ErrorText, Outcome, Screen } from '@/components/primitives';
import { ScreenTitle } from '@/components/screen-title';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { openStripe } from '@/lib/stripe';
import { supabase } from '@/lib/supabase';

const monthName = (period: string) =>
  new Date(`${period}T12:00:00Z`).toLocaleDateString('en-CA', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
const dayName = (iso: string) =>
  new Date(iso).toLocaleDateString('en-CA', { month: 'long', day: 'numeric', timeZone: OFFICE_TZ });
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

type Result = { of: 'card' | 'payout'; text: string; ok?: boolean };

export default function Money() {
  const userId = useSession().session?.user.id;
  const [bill, setBill] = useState<BillPreview | null>(null);
  const [card, setCard] = useState<Card>(null);
  const [payouts, setPayouts] = useState<PayoutSummary | null>(null);
  const [bills, setBills] = useState<Statement[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<'card' | 'payout' | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // What came of a button, shown under that button.
  const [outcome, setOutcome] = useState<Result | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      const [now, c, p, b] = await Promise.all([
        getMyBill(supabase),
        getMyCard(supabase, userId),
        getPayoutSummary(supabase),
        listMyStatements(supabase, userId),
      ]);
      setBill(now);
      setCard(c);
      setPayouts(p);
      setBills(b);
      setLoadError(null);
    } catch {
      setLoadError('Could not load your bill. Pull down to try again.');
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

  async function refresh() {
    setLoading(true);
    setOutcome(null);
    await load();
    setLoading(false);
  }

  async function addCard() {
    setBusy('card');
    setOutcome(null);
    try {
      await openStripe(await startCardSetup(supabase));
      await load();
    } catch (e) {
      setOutcome({ of: 'card', text: plainError(e, 'Could not open the card page.') });
    } finally {
      setBusy(null);
    }
  }

  async function payOut() {
    setBusy('payout');
    setOutcome(null);
    try {
      if (!payouts?.bank_ready) {
        const onboarding = await startPayoutOnboarding(supabase);
        if (!onboarding.ready) {
          if (onboarding.url) await openStripe(onboarding.url);
          // Back from Stripe: is the bank account ready now?
          const again = await startPayoutOnboarding(supabase);
          if (!again.ready) {
            setOutcome({
              of: 'payout',
              text: 'Stripe needs a few more details before we can pay you. Tap the button again to finish.',
            });
            await load();
            return;
          }
        }
      }
      const { amount } = await requestPayout(supabase, Crypto.randomUUID());
      setOutcome({
        of: 'payout',
        text: `Asked for ${formatCents(amount)}. We check payouts every few days and send it to your bank.`,
        ok: true,
      });
      await load();
    } catch (e) {
      const hint = e instanceof ActionError ? e.hint : undefined;
      setOutcome({
        of: 'payout',
        text:
          hint === 'not_available_yet'
            ? 'That credit is still inside the buyer return window. Try again after it ends.'
            : plainError(e, 'Could not ask for a payout.'),
      });
      await load();
    } finally {
      setBusy(null);
    }
  }

  const canPayOut =
    !!payouts && !payouts.open_request && payouts.payable >= payouts.minimum && payouts.payable > 0;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => void refresh()}
            tintColor={colors.green}
          />
        }
      >
        <Screen>
          <ScreenTitle>Money</ScreenTitle>
          {bill && <BillCard bill={bill} />}
          {loadError && <ErrorText>{loadError}</ErrorText>}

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
            {outcome?.of === 'card' && <Outcome text={outcome.text} ok={outcome.ok} />}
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
                      : 'Add your bank account'
                  }
                  busy={busy === 'payout'}
                  onPress={() => void payOut()}
                />
              ) : (
                <Body muted>
                  You can ask for a payout once {formatCents(payouts.minimum)} is ready.
                </Body>
              )}
              {outcome?.of === 'payout' && <Outcome text={outcome.text} ok={outcome.ok} />}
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
        </Screen>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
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
});
