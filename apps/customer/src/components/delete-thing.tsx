// Deletes one thing, after asking. Only for what is at home or not picked up yet (`canDelete`).
import { askToDelete, deleteThings, type MyItem } from '@storage/api';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Confirm } from '@/components/confirm';
import { LineIcon } from '@/components/line-icon';
import { Button, Outcome } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { themedStyles, useColors } from '@/lib/theme';

export function DeleteThing({
  item,
  line,
  onDeleted,
}: {
  item: MyItem;
  /** The last line of a list, and not a button of its own. */
  line?: boolean;
  onDeleted: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function remove() {
    setBusy(true);
    setProblem(undefined);
    try {
      await deleteThings(supabase, [item.id]);
      onDeleted();
    } catch (e) {
      setProblem(plainError(e));
      setAsking(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 10 }}>
      {problem && <Outcome text={problem} />}
      {asking ? (
        <Confirm
          {...askToDelete([item])}
          no="Keep it"
          busy={busy}
          onYes={() => void remove()}
          onNo={() => setAsking(false)}
        />
      ) : line ? (
        <DangerLine label="Delete it" onPress={() => setAsking(true)} />
      ) : (
        <Button
          label="Delete it"
          icon="trash"
          variant="secondary"
          onPress={() => setAsking(true)}
        />
      )}
    </View>
  );
}

/** The last line of a page: what takes the thing or the place itself away. */
export function DangerLine({ label, onPress }: { label: string; onPress: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.line, pressed && { opacity: 0.85 }]}
    >
      <LineIcon name="trash" color={colors.danger} />
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => ({
  line: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { fontFamily: type.semibold, fontSize: 16, lineHeight: 22, color: colors.danger },
}));
