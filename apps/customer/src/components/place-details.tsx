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

export function PlaceDetails({
  place,
  photo,
  canChange,
  onChanged,
}: {
  place: OwnPlace;
  photo?: Photo;
  canChange: boolean;
  onChanged: () => Promise<void>;
}) {
  const colors = useColors();
  const styles = useStyles();
  const showPhotos = useShowPhotos();
  const [open, setOpen] = useState<'photo' | 'size'>();
  const [typed, setTyped] = useState(() => sizeFields(place.kind, place));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const size = placeSizeText(place.kind, place);

  function show(next: typeof open) {
    setProblem(undefined);
    setTyped(sizeFields(place.kind, place));
    setOpen(next);
  }

  /** `change` answers false when they changed their mind. */
  async function run(change: () => Promise<boolean | void>) {
    setBusy(true);
    setProblem(undefined);
    try {
      if ((await change()) === false) return;
      await onChanged();
      setOpen(undefined);
    } catch (e) {
      setProblem(plainError(e));
    } finally {
      setBusy(false);
    }
  }

  const add = (source: 'camera' | 'library') =>
    run(async () => {
      const jpeg = await pickPhoto(source);
      if (!jpeg) return false;
      await setPlacePhoto(supabase, place.id, Crypto.randomUUID(), jpeg);
    });

  function saveSize() {
    const next = parseSize(place.kind, typed);
    if (!next.ok) return setProblem(next.message);
    void run(() => setPlaceSize(supabase, place.id, next.size));
  }

  if (!canChange && !photo && !size) return null;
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

      {canChange && !open && (
        <View style={styles.row}>
          <View style={styles.side}>
            <Button
              label={place.photo_path ? 'Change photo' : 'Add a photo'}
              variant="secondary"
              onPress={() => show('photo')}
            />
          </View>
          <View style={styles.side}>
            <Button
              label={size ? 'Change size' : 'Add the size'}
              variant="secondary"
              onPress={() => show('size')}
            />
          </View>
        </View>
      )}
      {open === 'photo' && (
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
        </>
      )}
      {open === 'size' && (
        <>
          <Body
            muted
          >{`In ${UNIT_WORD[sizeUnit(place.kind)]}. Leave out what you do not know.`}</Body>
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
        </>
      )}
      {problem && <Outcome text={problem} />}
      {open === 'size' && <Button label="Save the size" busy={busy} onPress={saveSize} />}
      {open && <Button label="Cancel" variant="secondary" onPress={() => show(undefined)} />}
    </View>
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
