// What all their things are worth, on Money: to buy again, and to sell.
import { describeValues, listAllStuff, valuesOf, type Values } from '@storage/api';
import { radii } from '@storage/ui';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { LinkRow } from '@/components/link-row';
import { Body } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { supabase } from '@/lib/supabase';
import { useTeams } from '@/lib/teams';
import { themedStyles } from '@/lib/theme';

/** Loads by itself, so that the bill does not wait for it and shows without it too. */
export function ValuesCard() {
  const styles = useStyles();
  const { all, ready } = useTeams();
  const [values, setValues] = useState<Values>();
  const [failed, setFailed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!ready || !all[0].ownerId) return;
      let here = true;
      listAllStuff(supabase, all)
        .then(({ items }) => {
          if (!here) return;
          setValues(valuesOf(items));
          setFailed(false);
        })
        .catch(() => here && setFailed(true));
      return () => {
        here = false;
      };
    }, [all, ready]),
  );

  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>
        {all.length > 1 ? 'What our things are worth' : 'What your things are worth'}
      </Text>
      {values ? (
        values.things > 0 ? (
          <ValueLines values={values} />
        ) : (
          <Body muted>Add your things, and their value shows here.</Body>
        )
      ) : (
        <Body muted>
          {failed ? 'Could not add it up. Open Money again to retry.' : 'Adding it up…'}
        </Body>
      )}
      <LinkRow
        icon="list"
        label="Inventory for insurance"
        detail="Download a list of your things for a claim"
        onPress={() => router.push('/insurance')}
      />
    </View>
  );
}

export function ValueLines({ values }: { values: Values }) {
  const styles = useStyles();
  return describeValues(values).map((v) => (
    <View key={v.key} accessible style={styles.value}>
      <View style={styles.line}>
        <Text style={styles.label}>{v.label}</Text>
        <Text style={styles.total}>{v.total}</Text>
      </View>
      <Text style={styles.small}>{v.detail}</Text>
    </View>
  ));
}

const useStyles = themedStyles((colors) => ({
  card: {
    gap: 12,
    padding: 16,
    borderRadius: radii.lg,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  title: { fontFamily: type.bold, fontSize: 17, color: colors.ink },
  value: { gap: 2 },
  line: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    columnGap: 12,
  },
  label: { fontFamily: type.semibold, fontSize: 15, color: colors.ink },
  total: { fontFamily: type.bold, fontSize: 20, color: colors.ink },
  small: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
}));
