// The list of someone's things, to save or send for an insurance claim.
import {
  describeProof,
  getInsuranceInventory,
  INVENTORY_NOTE,
  INVENTORY_PLACES,
  inventoryCsv,
  inventoryFileName,
  inventoryPdf,
  inventoryFiles,
  inventoryReady,
  inventoryScope,
  pickRows,
  rowValues,
  WHOLE_INVENTORY,
  type InsuranceInventory,
  type InventoryChoice,
} from '@storage/api';
import { radii } from '@storage/ui';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { BackScreen } from '@/components/back-screen';
import { Body, Button, Outcome } from '@/components/primitives';
import { Pill } from '@/components/shop-filters';
import { ValueLines } from '@/components/values-card';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { SHARE_VERB, shareFile } from '@/lib/share-file';
import { supabase } from '@/lib/supabase';
import { tapped } from '@/lib/tap';
import { useTeams } from '@/lib/teams';
import { themedStyles } from '@/lib/theme';

export default function InsuranceScreen() {
  const styles = useStyles();
  const { all, ready } = useTeams();
  const { profile } = useSession();
  const [inventory, setInventory] = useState<InsuranceInventory>();
  const [problem, setProblem] = useState<string>();
  const [choice, setChoice] = useState(WHOLE_INVENTORY);
  const [busy, setBusy] = useState<'pdf' | 'csv'>();
  const [outcome, setOutcome] = useState<{ text: string; ok?: boolean }>();

  const load = useCallback(async () => {
    if (!ready || !all[0].ownerId) return;
    try {
      setInventory(await getInsuranceInventory(supabase, all));
      setProblem(undefined);
    } catch {
      setProblem('Could not load your things. Check your connection.');
    }
  }, [all, ready]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const owners = inventory?.owners ?? [];
  const rows = pickRows(inventory?.rows ?? [], choice);

  function choose(part: Partial<InventoryChoice>) {
    tapped();
    setOutcome(undefined);
    setChoice((was) => ({ ...was, ...part }));
  }

  async function make(kind: 'pdf' | 'csv') {
    setBusy(kind);
    setOutcome(undefined);
    try {
      let missing = 0;
      let content: string | Uint8Array;
      if (kind === 'pdf') {
        const pdf = await inventoryPdf(rows, {
          name: profile?.full_name ?? null,
          scope: inventoryScope(choice, owners),
          owners,
          ...(await inventoryFiles(supabase, rows)),
        });
        missing = pdf.missing;
        content = pdf.bytes;
      } else content = inventoryCsv(rows, owners);
      const done = await shareFile(
        content,
        `${inventoryFileName()}.${kind}`,
        kind === 'pdf' ? 'application/pdf' : 'text/csv',
      );
      if (done || missing > 0) setOutcome({ text: inventoryReady(missing), ok: missing === 0 });
    } catch (e) {
      setOutcome({ text: plainError(e, 'Could not make the list. Try again.') });
    } finally {
      setBusy(undefined);
    }
  }

  const none = !!inventory && inventory.rows.length === 0;
  return (
    <BackScreen
      title="Inventory for insurance"
      loading={!inventory}
      problem={inventory ? undefined : problem}
      onReload={load}
    >
      <Body>
        After a fire, a flood or a theft, your insurer asks for a list of what you had. Keep a copy
        of yours somewhere safe.
      </Body>
      {none ? (
        <>
          <Body muted>There is nothing on your list yet.</Body>
          <Button label="Add things" onPress={() => router.navigate('/add')} />
        </>
      ) : (
        <>
          <View role="group" aria-label="Where the things are" style={styles.pills}>
            {INVENTORY_PLACES.map((p) => (
              <Pill
                key={p.key}
                label={p.label}
                on={choice.where === p.key}
                onPress={() => choose({ where: p.key })}
              />
            ))}
          </View>
          {owners.length > 0 && (
            <View role="group" aria-label="Whose things" style={styles.pills}>
              {[{ key: null, label: 'Everyone’s' }, ...owners].map((o) => (
                <Pill
                  key={o.key ?? ''}
                  label={o.label}
                  on={choice.owner === o.key}
                  onPress={() => choose({ owner: o.key })}
                />
              ))}
            </View>
          )}
          <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.title}>
              {rows.length} {rows.length === 1 ? 'thing' : 'things'}
            </Text>
            {rows.length > 0 ? (
              <>
                <ValueLines values={rowValues(rows)} />
                <Text style={styles.small}>{describeProof(rows)}</Text>
              </>
            ) : (
              <Body muted>Nothing fits that.</Body>
            )}
          </View>
          <Button
            label={`${SHARE_VERB} PDF with photos and receipts`}
            busy={busy === 'pdf'}
            disabled={!!busy || rows.length === 0}
            onPress={() => void make('pdf')}
          />
          <Button
            label={`${SHARE_VERB} spreadsheet`}
            variant="secondary"
            busy={busy === 'csv'}
            disabled={!!busy || rows.length === 0}
            onPress={() => void make('csv')}
          />
          {outcome && <Outcome text={outcome.text} ok={outcome.ok} />}
          <Text style={styles.small}>{INVENTORY_NOTE}</Text>
        </>
      )}
    </BackScreen>
  );
}

const useStyles = themedStyles((colors) => ({
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: {
    gap: 12,
    padding: 16,
    borderRadius: radii.lg,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  title: { fontFamily: type.bold, fontSize: 17, color: colors.ink },
  small: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
}));
