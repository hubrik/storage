// How big a place is, changed on its own page.
import { setPlaceSize } from '@storage/api';
import { parseSize, sizeFields, sizeUnit, UNIT_WORD, type OwnPlace } from '@storage/core';
import { useState } from 'react';
import { View } from 'react-native';
import { Body, Button, Field, Outcome } from '@/components/primitives';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';

const SIDES = [
  { side: 'width', label: 'Width' },
  { side: 'depth', label: 'Depth' },
  { side: 'height', label: 'Height' },
] as const;

export function ChangePlaceSize({
  place,
  onChanged,
  onCancel,
}: {
  place: OwnPlace;
  onChanged: () => Promise<void>;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [typed, setTyped] = useState(() => sizeFields(place.kind, place));

  async function save() {
    const next = parseSize(place.kind, typed);
    if (!next.ok) return setProblem(next.message);
    setBusy(true);
    setProblem(undefined);
    try {
      await setPlaceSize(supabase, place.id, next.size);
      await onChanged();
    } catch (e) {
      setProblem(plainError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Body muted>{`In ${UNIT_WORD[sizeUnit(place.kind)]}. Leave out what you do not know.`}</Body>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {SIDES.map(({ side, label }) => (
          <View key={side} style={{ flex: 1, minWidth: 0 }}>
            <Field
              label={label}
              value={typed[side]}
              onChangeText={(text) => {
                setTyped({ ...typed, [side]: text });
                setProblem(undefined);
              }}
              inputMode="decimal"
              maxLength={8}
            />
          </View>
        ))}
      </View>
      {problem && <Outcome text={problem} />}
      <Button label="Save the size" busy={busy} onPress={() => void save()} />
      <Button label="Cancel" variant="secondary" onPress={onCancel} />
    </>
  );
}
