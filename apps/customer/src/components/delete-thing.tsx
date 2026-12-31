// Deletes one thing, after asking. Only for what is at home or not picked up yet (`canDelete`).
import { askToDelete, deleteThings, type MyItem } from '@storage/api';
import { useState } from 'react';
import { View } from 'react-native';
import { Confirm } from '@/components/confirm';
import { Button, Outcome } from '@/components/primitives';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';

export function DeleteThing({
  item,
  asked = false,
  onKeep,
  onDeleted,
}: {
  item: MyItem;
  /** Asks at once: they chose Delete it already. */
  asked?: boolean;
  onKeep?: () => void;
  onDeleted: () => void;
}) {
  const [asking, setAsking] = useState(asked);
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
          onNo={onKeep ?? (() => setAsking(false))}
        />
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
