// The camera for one photo of each thing: it stays open, and shows how many there are so far.
import { radii } from '@storage/ui';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useFeedback } from '@/lib/feedback';
import type { Shot } from '@/lib/snaps';
import type { PhotoRow } from './photo-list-row';
import { PhotoStep } from './photo-step';
import { Body, Button, ErrorText, Heading } from './primitives';
import { themedStyles, useColors } from '@/lib/theme';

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
  const colors = useColors();
  const feedback = useFeedback();
  /** The phone is still handing over the chosen photos. With many that can take minutes. */
  const [fetching, setFetching] = useState(false);
  const [failed, setFailed] = useState(false);
  const last = list.rows.at(-1)?.picture;

  async function choose() {
    setFailed(false);
    setFetching(true);
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        orderedSelection: true,
        // As they are on the phone: converting each one first is slow.
        preferredAssetRepresentationMode:
          ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
      });
      if (!picked.canceled) picked.assets.forEach(list.snap);
    } catch {
      setFailed(true);
    } finally {
      setFetching(false);
    }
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
          <Button label="Check the list" busy={fetching} onPress={onCheck} />
          <Button label="Take back the last one" variant="secondary" onPress={list.undoSnap} />
        </>
      )}
      {list.snapped === 0 && list.rows.length > 0 && (
        <Button label="Back to the list" variant="secondary" onPress={onCheck} />
      )}
      {fetching && (
        <View style={styles.line} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.ink} accessibilityLabel="Getting your photos" />
          <Text style={styles.count}>Getting your photos… Many can take a minute.</Text>
        </View>
      )}
      {failed && (
        <ErrorText>
          Those photos did not come through, so none were added. Check your connection, or choose
          fewer at a time.
        </ErrorText>
      )}
      <Button
        label="Choose photos from this phone"
        variant="secondary"
        busy={fetching}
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
