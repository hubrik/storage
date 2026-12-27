// My hours and pay: this pay period so far, the one before, what was paid, and my shifts.
import {
  getPayPeriod,
  listPayRates,
  listRecordedPay,
  listShifts,
  rateOn,
  type PayPeriod,
  type PayRate,
  type RecordedPay,
  type Shift,
} from '@storage/api';
import {
  addDays,
  dateIn,
  formatCents,
  formatMinutes,
  OFFICE_TZ,
  payPeriodLabel,
  shiftMinutes,
  timeIn,
  wallTimeToIso,
} from '@storage/core';

import { router } from 'expo-router';
import { useCallback } from 'react';
import { ActivityIndicator, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Body,
  Button,
  Card,
  Heading,
  Outcome,
  Row,
  Screen,
  Subheading,
} from '@/components/primitives';
import { useLoad } from '@/lib/load';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';

const shortDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-CA', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: OFFICE_TZ,
  });

export default function MyPay() {
  const colors = useColors();
  const { profile } = useSession();
  const id = profile?.id;
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      if (!id) return null;
      const current = await getPayPeriod(supabase, id);
      const last = await getPayPeriod(supabase, id, addDays(current.period_start, -1));
      const [rates, recorded, shifts] = await Promise.all([
        listPayRates(supabase, id),
        listRecordedPay(supabase, id),
        listShifts(supabase, id, wallTimeToIso(OFFICE_TZ, last.period_start, '00:00')),
      ]);
      return { current, last, rates, recorded, shifts };
    }, [id]),
  );
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }}>
        <Screen>
          <Heading>My hours and pay</Heading>
          {error && (
            <>
              <Outcome text={error} />
              <Button label="Try again" variant="secondary" onPress={reload} />
            </>
          )}
          {!data && !error && <ActivityIndicator color={colors.green} />}
          {data && <Pay {...data} />}
          <Button label="Back" variant="secondary" onPress={() => router.back()} />
        </Screen>
      </ScrollView>
    </SafeAreaView>
  );
}

function Pay({
  current,
  last,
  rates,
  recorded,
  shifts,
}: {
  current: PayPeriod;
  last: PayPeriod;
  rates: PayRate[];
  recorded: RecordedPay[];
  shifts: Shift[];
}) {
  const rate = rateOn(rates, dateIn(OFFICE_TZ));
  return (
    <>
      <PeriodCard title="This pay period so far" pay={current} />
      {!last.paid_at && last.total + last.minutes > 0 && (
        <PeriodCard title="Last pay period, not paid yet" pay={last} />
      )}
      <Body muted>
        Before tax, deductions, overtime and vacation pay. A shift counts once you clock out.
      </Body>

      <Subheading>My rate</Subheading>
      <Card>
        {!rate && <Body>No pay rate is set yet. Ask an admin.</Body>}
        {rate && rate.hourly_cents > 0 && (
          <Row label="Per hour" value={formatCents(rate.hourly_cents)} />
        )}
        {rate && rate.per_pickup_cents > 0 && (
          <Row label="Per pickup" value={formatCents(rate.per_pickup_cents)} />
        )}
        {rate && rate.per_period_cents > 0 && (
          <Row label="Each pay period" value={formatCents(rate.per_period_cents)} />
        )}
        {rate && rate.hourly_cents + rate.per_pickup_cents + rate.per_period_cents === 0 && (
          <Body>Unpaid</Body>
        )}
      </Card>

      <Subheading>My shifts</Subheading>
      {shifts.length === 0 && <Body muted>No shifts in these two pay periods.</Body>}
      {shifts.length > 0 && (
        <Card>
          {shifts.map((s) => (
            <Row
              key={s.id}
              label={`${shortDay(s.started_at)}, ${timeIn(OFFICE_TZ, s.started_at)} to ${
                s.ended_at ? timeIn(OFFICE_TZ, s.ended_at) : 'now'
              }${s.break_minutes ? `, ${s.break_minutes} min break` : ''}${
                s.changed_at ? ' (set by an admin)' : ''
              }`}
              value={formatMinutes(shiftMinutes(s))}
            />
          ))}
        </Card>
      )}

      <Subheading>Paid</Subheading>
      {recorded.length === 0 && <Body muted>Nothing recorded as paid yet.</Body>}
      {recorded.map((r) => (
        <PeriodCard
          key={r.id}
          title={`Paid ${shortDay(r.paid_at)}`}
          pay={{ ...r, clocked_in: false, long_days: [] }}
        />
      ))}
    </>
  );
}

function PeriodCard({ title, pay }: { title: string; pay: PayPeriod }) {
  return (
    <Card>
      <Body muted>
        {title} · {payPeriodLabel(pay.period_start, pay.period_end)}
      </Body>
      <Row label={formatMinutes(pay.minutes)} value={formatCents(pay.hours_amount)} />
      {pay.pickups_amount > 0 && (
        <Row
          label={pay.pickups === 1 ? '1 pickup' : `${pay.pickups} pickups`}
          value={formatCents(pay.pickups_amount)}
        />
      )}
      {pay.fixed_amount > 0 && <Row label="Fixed amount" value={formatCents(pay.fixed_amount)} />}
      {pay.adjustment !== 0 && (
        <Row label={pay.adjustment_note ?? 'Adjustment'} value={formatCents(pay.adjustment)} />
      )}
      <Row label="Total" value={formatCents(pay.total)} strong />
    </Card>
  );
}
