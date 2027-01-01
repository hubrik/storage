// The camera for one photo of each thing: it stays open, and shows how many there are so far.
import { radii } from '@storage/ui';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Text, View } from 'react-native';
import { useFeedback } from '@/lib/feedback';
import type { Shot } from '@/lib/snaps';
import type { PhotoRow } from './photo-list-row';
import { PhotoStep } from './photo-step';
import { Body, Button, ErrorText, Heading } from './primitives';
import { themedStyles } from '@/lib/theme';

export function SnapEach({
  list,
  onCheck,
}: {
  list: {
    rows: readonly PhotoRow[];
    snapped: number;
    problem?: string;
    snap: (shot: Shot) => void;
    undoSnap: () => void;
  };
  onCheck: () => void;
}) {
  const styles = useStyles();
  const feedback = useFeedback();
  const last = list.rows.at(-1)?.picture;

  async function choose() {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      orderedSelection: true,
    });
    if (!picked.canceled) picked.assets.forEach(list.snap);
  }

  return (
    <>
      <Heading>Snap each thing</Heading>
      <Body>One photo for each thing. Keep going: the names fill in by themselves.</Body>
      <PhotoStep
        label="Snap"
        each={(shot) => {
          feedback.ok();
          list.snap(shot);
        }}
      />
      {list.problem && <ErrorText>{list.problem}</ErrorText>}
      {list.snapped > 0 && (
        <>
          <View style={styles.line}>
            {last && (
              <Image
                source={{ uri: last.uri }}
                style={styles.last}
                contentFit="cover"
                accessibilityLabel="The last photo"
              />
            )}
            <Text style={styles.count}>
              {`${list.snapped} ${list.snapped === 1 ? 'thing' : 'things'} snapped`}
            </Text>
          </View>
          <Button label="Check the list" onPress={onCheck} />
          <Button label="Take back the last one" variant="secondary" onPress={list.undoSnap} />
        </>
      )}
      {list.snapped === 0 && list.rows.length > 0 && (
        <Button label="Back to the list" variant="secondary" onPress={onCheck} />
      )}
      <Button
        label="Choose photos from this phone"
        variant="secondary"
        onPress={() => void choose()}
      />
    </>
  );
}

const useStyles = themedStyles((colors) => ({
  // As tall as the photo from the start, so the buttons stay put under a finger when it appears.
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64 },
  last: { width: 64, height: 64, borderRadius: radii.sm },
  count: { flex: 1, fontSize: 20, fontWeight: '700', color: colors.ink },
}));
