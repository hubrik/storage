// This month's bill: what storage costs, what sales took off, what is left to pay.
import type { BillPreview } from '@storage/api';
import { formatCents, OFFICE_TZ } from '@storage/core';
import { colors, radii } from '@storage/ui';
import { StyleSheet, Text, View } from 'react-native';
import { type } from '@/lib/fonts';

const monthName = (iso: string) =>
  new Date(iso).toLocaleDateString('en-CA', { month: 'long', timeZone: OFFICE_TZ });

export function BillCard({ bill }: { bill: BillPreview }) {
  const parts: string[] = [];
  if (bill.bins)
    parts.push(`${bill.bins} ${bill.bins === 1 ? 'bin' : 'bins'} × ${formatCents(bill.bin_price)}`);
  if (bill.oversized_spots)
    parts.push(`${bill.oversized_spots} oversized × ${formatCents(bill.oversized_price)}`);
  if (bill.shelf_things)
    parts.push(`${bill.shelf_things} on a shelf × ${formatCents(bill.shelf_price)}`);
  const covered =
    bill.charges > 0
      ? Math.min(100, Math.round((bill.credit / bill.charges) * 100))
      : bill.credit > 0
        ? 100
        : 0;
  const coverLine =
    bill.left_over > 0
      ? `Your sales cover the whole bill. ${formatCents(bill.left_over)} extra is yours.`
      : bill.credit > 0
        ? `Your sales cover ${covered}% of this month. Sell more to pay less.`
        : 'Put things up for sale and your share comes off this bill.';
  return (
    <View
      style={styles.card}
      accessible
      accessibilityLabel={`${monthName(bill.month_start)} bill. ${formatCents(bill.due)} to pay. ${coverLine}`}
    >
      <View style={styles.row}>
        <Text style={styles.small}>{monthName(bill.month_start)} bill</Text>
        <Text style={styles.small}>{parts.join(' + ')}</Text>
      </View>
      <View style={[styles.row, { justifyContent: 'flex-start', gap: 8, marginTop: 6 }]}>
        <Text style={styles.due}>{formatCents(bill.due)}</Text>
        <Text style={styles.sub}>{bill.due === 0 ? 'to pay. Nice.' : 'to pay'}</Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${covered}%` }]} />
      </View>
      <View style={[styles.row, { marginTop: 8 }]}>
        <Text style={styles.credit}>
          {bill.credit > 0 ? '−' : ''}
          {formatCents(bill.credit)} from sales
        </Text>
        <Text style={styles.small}>{formatCents(bill.charges)} this month</Text>
      </View>
      <Text style={styles.cover}>{coverLine}</Text>
      {bill.intake > 0 && (
        <Text style={styles.note}>Includes {formatCents(bill.intake)} one-time intake</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.ink, borderRadius: radii.lg, padding: 18 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  small: { fontFamily: type.body, fontSize: 13, color: colors.mutedOnInk, flexShrink: 1 },
  due: { fontFamily: type.heading, fontSize: 34, color: colors.white },
  sub: { fontFamily: type.body, fontSize: 14, color: colors.mutedOnInk },
  track: {
    marginTop: 12,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.inkSoft,
    overflow: 'hidden',
  },
  fill: { height: 10, borderRadius: 5, backgroundColor: colors.greenLight },
  credit: { fontFamily: type.semibold, fontSize: 13, color: colors.greenLight },
  cover: { marginTop: 8, fontFamily: type.body, fontSize: 13, lineHeight: 18, color: '#E4E7E4' },
  note: {
    marginTop: 6,
    fontFamily: type.body,
    fontSize: 12,
    lineHeight: 17,
    color: colors.mutedOnInk,
  },
});
