// What a room, shelf or bin looks like and how big it is, and changing both.
import { removePlacePhoto, setPlacePhoto, setPlaceSize } from '@storage/api';
import {
  parseSize,
  placeSizeText,
  sizeFields,
  sizeUnit,
  UNIT_WORD,
  type OwnPlace,
} from '@storage/core';
import { radii } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useShowPhotos } from '@/components/photo-viewer';
import { Body, Button, Field, Outcome } from '@/components/primitives';
import { ThingPhoto, type Photo } from '@/components/thing-photo';
import { type } from '@/lib/fonts';
import { pickPhoto } from '@/lib/photos';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { themedStyles, useColors } from '@/lib/theme';

const SIDES = [
  { side: 'width', label: 'Width' },
  { side: 'depth', label: 'Depth' },
  { side: 'height', label: 'Height' },
] as const;

/** Its photo and size, when it has them. */
export function PlaceDetails({ place, photo }: { place: OwnPlace; photo?: Photo }) {
  const colors = useColors();
  const styles = useStyles();
  const showPhotos = useShowPhotos();
  const size = placeSizeText(place.kind, place);

  if (!photo && !size) return null;
  return (
    <View style={{ gap: 12 }}>
      {photo && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Photo of ${place.name}`}
          onPress={() =>
            showPhotos({
              title: place.name,
              photos: [{ key: photo.path ?? photo.url, url: photo.url }],
            })
          }
          style={styles.photo}
        >
          <ThingPhoto photo={photo} icon={40} color={colors.storedBlue} />
        </Pressable>
      )}
      {size && (
        <View>
          <Text style={styles.size}>{size}</Text>
          {place.width !== null && (
            <Text style={styles.sides}>
              {place.height !== null ? 'Width × depth × height' : 'Width × depth'}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

type Change = {
  place: OwnPlace;
  onChanged: () => Promise<void>;
  onCancel: () => void;
};

function useChange(onChanged: Change['onChanged']) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  /** `change` answers false when they changed their mind. */
  async function run(change: () => Promise<boolean | void>) {
    setBusy(true);
    setProblem(undefined);
    try {
      if ((await change()) !== false) await onChanged();
    } catch (e) {
      setProblem(plainError(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, problem, setProblem, run };
}

export function ChangePlacePhoto({ place, onChanged, onCancel }: Change) {
  const { busy, problem, run } = useChange(onChanged);
  const add = (source: 'camera' | 'library') =>
    run(async () => {
      const jpeg = await pickPhoto(source);
      if (!jpeg) return false;
      await setPlacePhoto(supabase, place.id, Crypto.randomUUID(), jpeg);
    });
  return (
    <>
      <Button label="Take a photo" busy={busy} onPress={() => void add('camera')} />
      <Button
        label="Choose a photo"
        variant="secondary"
        busy={busy}
        onPress={() => void add('library')}
      />
      {place.photo_path && (
        <Button
          label="Remove the photo"
          variant="secondary"
          busy={busy}
          onPress={() => void run(() => removePlacePhoto(supabase, place.id))}
        />
      )}
      {problem && <Outcome text={problem} />}
      <Button label="Cancel" variant="secondary" onPress={onCancel} />
    </>
  );
}

export function ChangePlaceSize({ place, onChanged, onCancel }: Change) {
  const styles = useStyles();
  const { busy, problem, setProblem, run } = useChange(onChanged);
  const [typed, setTyped] = useState(() => sizeFields(place.kind, place));

  function save() {
    const next = parseSize(place.kind, typed);
    if (!next.ok) return setProblem(next.message);
    void run(() => setPlaceSize(supabase, place.id, next.size));
  }

  return (
    <>
      <Body muted>{`In ${UNIT_WORD[sizeUnit(place.kind)]}. Leave out what you do not know.`}</Body>
      <View style={styles.row}>
        {SIDES.map(({ side, label }) => (
          <View key={side} style={styles.side}>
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
      <Button label="Save the size" busy={busy} onPress={save} />
      <Button label="Cancel" variant="secondary" onPress={onCancel} />
    </>
  );
}

const useStyles = themedStyles((colors) => ({
  photo: {
    height: 200,
    overflow: 'hidden',
    borderRadius: radii.md,
    backgroundColor: colors.storedTint,
  },
  size: { fontFamily: type.semibold, fontSize: 16, lineHeight: 22, color: colors.ink },
  sides: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  row: { flexDirection: 'row', gap: 10 },
  side: { flex: 1, minWidth: 0 },
}));
