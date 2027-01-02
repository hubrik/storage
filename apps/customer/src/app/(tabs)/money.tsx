// Money: this month's bill, the card it is charged to, money from sales, and past bills.
import {
  ActionError,
  cardLine,
  describePlanPayment,
  describeStatement,
  getHostStorage,
  getMyBill,
  getMyCard,
  getMyHostMoney,
  getPayoutSummary,
  listMyStatements,
  listPlanPayments,
  moneyDay,
  paymentDay,
  requestPayout,
  startCardSetup,
  startPayoutOnboarding,
  statementMonth,
  type BillPreview,
  type Card,
  type HostMoney,
  type HostPayment,
  type PayoutSummary,
  type PlanPayment,
  type Statement,
} from '@storage/api';
import { formatCents, formatPrice } from '@storage/core';
import { radii } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { BillCard } from '@/components/bill-card';
import { HostEarnings, HostPayments } from '@/components/host-money';
import { Body, Button, ErrorText, Outcome } from '@/components/primitives';
import { ScreenTitle } from '@/components/screen-title';
import { ValuesCard } from '@/components/values-card';
import { SlidingScreen } from '@/components/slide-away';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { openStripe } from '@/lib/stripe';
import { supabase } from '@/lib/supabase';
import { themedStyles, useColors } from '@/lib/theme';

type Result = { of: 'card' | 'payout'; text: string; ok?: boolean };

export default function Money() {
  const colors = useColors();
  const styles = useStyles();
  const userId = useSession().session?.user.id;
  const [bill, setBill] = useState<BillPreview | null>(null);
  const [card, setCard] = useState<Card>(null);
  const [payouts, setPayouts] = useState<PayoutSummary | null>(null);
  const [bills, setBills] = useState<Statement[]>([]);
  const [plan, setPlan] = useState<PlanPayment[]>([]);
  const [toHosts, setToHosts] = useState<HostPayment[]>([]);
  const [earned, setEarned] = useState<HostMoney['payments']>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<'card' | 'payout' | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // What came of a button, shown under that button.
  const [outcome, setOutcome] = useState<Result | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      const [now, c, p, b, paid, stored, hosting] = await Promise.all([
        getMyBill(supabase),
        getMyCard(supabase, userId),
        getPayoutSummary(supabase),
        listMyStatements(supabase, userId),
        listPlanPayments(supabase, userId),
        getHostStorage(supabase),
        getMyHostMoney(supabase),
      ]);
      setBill(now);
      setCard(c);
      setPayouts(p);
      setBills(b);
      setPlan(paid);
      setToHosts(stored.payments);
      setEarned(hosting.payments);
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
    <SlidingScreen header={<ScreenTitle>Money</ScreenTitle>}>
      {({ top, bottom, scroll }) => (
        <Animated.ScrollView
          {...scroll}
          contentContainerStyle={{
            paddingTop: top + 4,
            paddingHorizontal: 20,
            paddingBottom: bottom + 20,
            gap: 16,
          }}
          refreshControl={
            <RefreshControl
              refreshing={loading}
              progressViewOffset={top}
              onRefresh={() => void refresh()}
              tintColor={colors.green}
            />
          }
        >
          {bill && <BillCard bill={bill} />}
          {loadError && <ErrorText>{loadError}</ErrorText>}
          <ValuesCard />

          <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              Card for your bill
            </Text>
            <Body muted>{cardLine(card)}</Body>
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
                  {payouts.next_available_at ? ` from ${moneyDay(payouts.next_available_at)}` : ''},
                  once buyers can no longer return them. It already counts toward your bill.
                </Body>
              )}
              {payouts.owed > 0 && (
                <Body muted>You owe {formatCents(payouts.owed)} on your bill.</Body>
              )}
              {payouts.open_request ? (
                <Body>
                  You asked for {formatCents(payouts.open_request.amount)} on{' '}
                  {moneyDay(payouts.open_request.created_at)}. It is on its way.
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
                  <Text style={styles.label}>{statementMonth(s.period)}</Text>
                  <Text style={styles.amount}>{formatCents(s.amount_due)}</Text>
                </View>
                <Text style={[styles.small, s.status === 'failed' && { color: colors.danger }]}>
                  {describeStatement(s).status}
                </Text>
                <Text style={styles.small}>{describeStatement(s).line}</Text>
              </View>
            ))}
          </View>

          {toHosts.length > 0 && (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                Storage with a host
              </Text>
              <HostPayments payments={toHosts} />
            </View>
          )}

          {earned.length > 0 && (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                What you earn as a host
              </Text>
              <Body muted>Stripe sends this to your bank account by itself.</Body>
              <HostEarnings payments={earned} />
            </View>
          )}

          {plan.length > 0 && (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                Unlimited plan
              </Text>
              {plan.map((p) => (
                <View key={p.id} style={styles.bill}>
                  <View style={styles.row}>
                    <Text style={styles.label}>{paymentDay(p.paid_at)}</Text>
                    <Text style={styles.amount}>{formatPrice(p.amount_cents, p.currency)}</Text>
                  </View>
                  <Text style={styles.small}>{describePlanPayment(p)}</Text>
                </View>
              ))}
            </View>
          )}
        </Animated.ScrollView>
      )}
    </SlidingScreen>
  );
}

const useStyles = themedStyles((colors) => ({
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
}));
