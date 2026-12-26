// This month's bill: what storage costs, what sales took off, what is left to pay.
import { billMonth, describeBill, type BillPreview } from '@storage/api';
import { formatCents } from '@storage/core';
import { radii } from '@storage/ui';
import { Text, View } from 'react-native';
import { type } from '@/lib/fonts';
import { themedStyles } from '@/lib/theme';

export function BillCard({ bill }: { bill: BillPreview }) {
  const styles = useStyles();
  const { parts, covered, coverLine } = describeBill(bill);
  return (
    <View
      style={styles.card}
      accessible
      accessibilityLabel={`${billMonth(bill.month_start)} bill. ${formatCents(bill.due)} to pay. ${coverLine}`}
    >
      <View style={styles.row}>
        <Text style={styles.small}>{billMonth(bill.month_start)} bill</Text>
        <Text style={styles.small}>{parts}</Text>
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
        <Text style={styles.note}>
          Includes {formatCents(bill.intake)} for intake, pickups and deliveries
        </Text>
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  card: { backgroundColor: colors.panel, borderRadius: radii.lg, padding: 18 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  small: { fontFamily: type.body, fontSize: 13, color: colors.mutedOnPanel, flexShrink: 1 },
  due: { fontFamily: type.heading, fontSize: 34, color: colors.onPanel },
  sub: { fontFamily: type.body, fontSize: 14, color: colors.mutedOnPanel },
  track: {
    marginTop: 12,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.trackOnPanel,
    overflow: 'hidden',
  },
  fill: { height: 10, borderRadius: 5, backgroundColor: colors.greenOnPanel },
  credit: { fontFamily: type.semibold, fontSize: 13, color: colors.greenOnPanel },
  cover: {
    marginTop: 8,
    fontFamily: type.body,
    fontSize: 13,
    lineHeight: 18,
    color: colors.mutedOnPanel,
  },
  note: {
    marginTop: 6,
    fontFamily: type.body,
    fontSize: 12,
    lineHeight: 17,
    color: colors.mutedOnPanel,
  },
}));
