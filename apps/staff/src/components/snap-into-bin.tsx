// At the unit: snap each thing for a bin, check the names, and add them all at once.
import { useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';

import { useBinList } from '@/lib/bin-list';
import { useFeedback } from '@/lib/feedback';
import { PhotoListRow } from './photo-list-row';
import { Body, Button, ErrorText, Heading } from './primitives';
import { SnapEach } from './snap-each';
import { useColors } from '@/lib/theme';

const things = (n: number) => `${n} ${n === 1 ? 'thing' : 'things'}`;

export function SnapIntoBin({
  containerName,
  containerCode,
  ownerId,
  count,
  onAdded,
  onWaiting,
  onByHand,
  doneLabel,
  onDone,
}: {
  containerName: string;
  containerCode: string;
  ownerId: string;
  /** How many went in so far. */
  count: number;
  onAdded: (n: number) => void;
  /** How many are ticked and not in the bin yet. */
  onWaiting: (n: number) => void;
  onByHand: () => void;
  /** When there is no shelf to scan next. */
  doneLabel?: string;
  onDone: () => void;
}) {
  const colors = useColors();
  const list = useBinList(ownerId);
  const [checking, setChecking] = useState(false);
  const feedback = useFeedback();
  const waiting = Math.max(list.snapped, list.rows.filter((r) => r.taking).length);
  const unnamed = list.rows.filter((r) => r.naming && !r.title.trim()).length;

  useEffect(() => onWaiting(waiting), [onWaiting, waiting]);

  const done = (
    <Button
      label={
        doneLabel ??
        (count === 0 ? 'Wrong bin? Scan again' : `Done with ${containerName}: scan shelf`)
      }
      variant="secondary"
      onPress={onDone}
    />
  );

  return (
    <ScrollView
      contentContainerStyle={{ gap: 14 }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <Text style={{ fontSize: 20, fontWeight: '700', color: colors.ink }}>
        Bin {containerName} · {count} added
      </Text>
      {!checking && (
        <>
          <SnapEach list={list} onCheck={() => setChecking(true)} />
          {waiting === 0 && list.rows.length === 0 && (
            <>
              <Button label="One at a time instead" variant="secondary" onPress={onByHand} />
              {done}
            </>
          )}
        </>
      )}
      {checking && (
        <>
          <Heading>Check the list</Heading>
          <Body>Tap a name to fix it. Untick what is not going in.</Body>
          {list.problem && <ErrorText>{list.problem}</ErrorText>}
          {unnamed > 0 && <Body>{`Finding names for ${things(unnamed)}…`}</Body>}
          {list.rows.map((row) => (
            <PhotoListRow
              key={row.id}
              row={row}
              onChange={(to) => list.change(row.id, to)}
              onNameAgain={() => list.nameAgain(row.id)}
            />
          ))}
          <Button label="Snap more things" variant="secondary" onPress={() => setChecking(false)} />
          {list.bin.length > 0 && (
            <Button
              label={`Add ${things(list.bin.length)} to ${containerName}`}
              variant="go"
              onPress={() => {
                const left = list.rows.length - list.bin.length;
                onAdded(list.addAll({ code: containerCode, kind: 'bin', ownerId }));
                feedback.done();
                setChecking(left > 0);
              }}
            />
          )}
          {!list.rows.some((r) => r.taking) && done}
        </>
      )}
    </ScrollView>
  );
}
