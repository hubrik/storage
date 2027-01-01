// Payments for storage with a host: what someone paid, and what a host earned.
import { startPayoutOnboarding, type HostMoney, type HostPayment } from '@storage/api';
import {
  formatCents,
  hostBillWords,
  hostEarningStatus,
  hostPaymentStatus,
  hostPeriod,
  type HostBillLine,
} from '@storage/core';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Outcome } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { addCard, NO_CARD_YET } from '@/lib/card';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { openStripe } from '@/lib/stripe';
import { supabase } from '@/lib/supabase';
import { themedStyles } from '@/lib/theme';

type Row = {
  id: string;
  who: string;
  from: string | null;
  to: string | null;
  lines: HostBillLine[];
  cents: number;
  status: string;
  bad: boolean;
};

function Payments({ rows }: { rows: Row[] }) {
  const styles = useStyles();
  return rows.map((p) => (
    <View key={p.id} style={styles.payment}>
      <View style={styles.row}>
        <Text style={styles.label}>
          {p.from && p.to ? `${p.who}, ${hostPeriod(p.from, p.to)}` : p.who}
        </Text>
        <Text style={styles.amount}>{formatCents(p.cents)}</Text>
      </View>
      <Text style={[styles.small, p.bad && styles.bad]}>{p.status}</Text>
      <Text style={styles.small}>{p.lines.map(hostBillWords).join(', ')}</Text>
    </View>
  ));
}

/** What someone paid their hosts. */
export const HostPayments = ({ payments }: { payments: HostPayment[] }) => (
  <Payments
    rows={payments.map((p) => ({
      ...p,
      who: p.host,
      cents: p.amount_cents,
      status: hostPaymentStatus(p),
      bad: p.status === 'failed',
    }))}
  />
);

/** What a host earned, after our share. */
export const HostEarnings = ({ payments }: { payments: HostMoney['payments'] }) => (
  <Payments
    rows={payments.map((p) => ({
      ...p,
      who: p.renter,
      cents: p.host_cents,
      status: hostEarningStatus(p),
      bad: p.status === 'failed',
    }))}
  />
);

/** What a visit costs, line by line. */
export function HostBillLines({ lines }: { lines: HostBillLine[] }) {
  const styles = useStyles();
  return lines.map((l) => (
    <View key={`${l.what} ${l.each_cents}`} style={styles.row}>
      <Text style={styles.line}>{hostBillWords(l)}</Text>
      <Text style={styles.line}>{formatCents(l.cents)}</Text>
    </View>
  ));
}

/** Opens a page of Stripe's, for the card that pays or the bank account that is paid. */
export function StripeButton({
  what,
  change,
  onBack,
}: {
  what: 'card' | 'bank';
  /** They have one already. */
  change?: boolean;
  /** Back from Stripe. */
  onBack: () => Promise<unknown>;
}) {
  const me = useSession().session?.user.id;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  async function open() {
    if (!me) return;
    setBusy(true);
    setProblem(undefined);
    try {
      if (what === 'card') {
        if (await addCard(me)) setProblem(NO_CARD_YET);
      } else {
        const bank = await startPayoutOnboarding(supabase);
        if (bank.url) {
          await openStripe(bank.url);
          // This also takes over from Stripe what they filled in.
          if (!(await startPayoutOnboarding(supabase)).ready)
            setProblem('Stripe needs a few more details, or is still checking them.');
        }
      }
      await onBack();
    } catch (e) {
      setProblem(plainError(e, 'Could not open the page of Stripe.'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        label={what === 'bank' ? 'Add your bank account' : change ? 'Change card' : 'Add a card'}
        variant={what === 'bank' ? 'secondary' : 'primary'}
        busy={busy}
        onPress={() => void open()}
      />
      {problem && <Outcome text={problem} />}
    </>
  );
}

const useStyles = themedStyles((colors) => ({
  payment: { gap: 2, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 },
  label: { flex: 1, fontFamily: type.semibold, fontSize: 15, color: colors.ink },
  amount: { fontFamily: type.bold, fontSize: 17, color: colors.ink },
  small: { fontFamily: type.body, fontSize: 14, color: colors.muted },
  bad: { color: colors.danger },
  line: { flexShrink: 1, fontFamily: type.body, fontSize: 16, lineHeight: 22, color: colors.ink },
}));
