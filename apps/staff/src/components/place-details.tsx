// What a bin, shelf or spot looks like and how big it is, and changing both.
import {
  getPlaceDetails,
  placePhotoUrls,
  removePlacePhoto,
  setPlacePhoto,
  setPlaceSize,
} from '@storage/api';
import {
  parseSize,
  placeSizeText,
  sizeFields,
  sizeUnit,
  UNIT_WORD,
  type SizeFields,
} from '@storage/core';
import { radii } from '@storage/ui';
import { Image } from 'expo-image';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFeedback } from '@/lib/feedback';
import { useLoad } from '@/lib/load';
import { forgetPhoto, readPhoto } from '@/lib/photos';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';
import { PhotoStep, type KeptPhoto } from './photo-step';
import { Body, Button, ErrorText, Field } from './primitives';

const NO_SIGNAL = 'No signal. Try again in a moment.';

async function load(id: string) {
  const place = await getPlaceDetails(supabase, id);
  const path = place?.photo_path;
  // The size is worth showing without the picture.
  const urls = path ? await placePhotoUrls(supabase, [path]).catch(() => undefined) : undefined;
  return { place, photo: path ? urls?.[path] : undefined };
}

export function PlaceDetails({ id, name }: { id: string; name: string }) {
  const colors = useColors();
  const feedback = useFeedback();
  const { data, error, reload } = useLoad(useCallback(() => load(id), [id]));
  const [open, setOpen] = useState<'photo' | 'size'>();
  const [typed, setTyped] = useState<SizeFields>({ width: '', depth: '', height: '' });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  // What is in it says so too when there is no signal.
  if (error && !data) return null;
  const place = data?.place;
  if (!place) return null;
  const { kind, photo_path: path } = place;
  const size = placeSizeText(kind, place.size);

  function show(next: typeof open) {
    setProblem(undefined);
    if (place) setTyped(sizeFields(place.kind, place.size));
    setOpen(next);
  }

  /** Needs a signal, so nothing is half done. */
  async function run(change: () => Promise<void>) {
    setBusy(true);
    setProblem(undefined);
    try {
      await change();
      feedback.done();
      setOpen(undefined);
      reload();
    } catch (e) {
      feedback.error();
      setProblem(plainError(e, NO_SIGNAL));
    } finally {
      setBusy(false);
    }
  }

  const send = (kept: KeptPhoto) =>
    run(async () => {
      try {
        await setPlacePhoto(supabase, id, kept.id, await readPhoto(kept.uri));
      } finally {
        forgetPhoto(kept.uri);
      }
    });

  function saveSize() {
    const next = parseSize(kind, typed);
    if (!next.ok) return setProblem(next.message);
    void run(() => setPlaceSize(supabase, id, next.size));
  }

  return (
    <View style={{ gap: 14 }}>
      {data.photo && open !== 'photo' && (
        <Image
          source={{ uri: data.photo, cacheKey: path ?? undefined }}
          accessibilityLabel={`Photo of ${name}`}
          contentFit="cover"
          style={{
            width: '100%',
            height: 220,
            borderRadius: radii.lg,
            backgroundColor: colors.soldTint,
          }}
        />
      )}
      {size && <Body>{`Size: ${size}`}</Body>}
      {!open && (
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Button
              label={path ? 'Change photo' : 'Add a photo'}
              variant="secondary"
              onPress={() => show('photo')}
            />
          </View>
          <View style={{ flex: 1 }}>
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
          <PhotoStep label="Take the photo" onPhoto={(kept) => void send(kept)} />
          {busy && <Body muted>Saving…</Body>}
          {path && (
            <Button
              label="Remove the photo"
              variant="secondary"
              busy={busy}
              onPress={() => void run(() => removePlacePhoto(supabase, id))}
            />
          )}
        </>
      )}
      {open === 'size' && (
        <>
          <Body muted>{`In ${UNIT_WORD[sizeUnit(kind)]}. Leave out what you do not know.`}</Body>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            {(['width', 'depth', 'height'] as const).map((side) => (
              <View key={side} style={{ flex: 1, minWidth: 0 }}>
                <Field
                  label={{ width: 'Width', depth: 'Depth', height: 'Height' }[side]}
                  value={typed[side]}
                  onChangeText={(text) => setTyped({ ...typed, [side]: text })}
                  inputMode="decimal"
                  maxLength={8}
                />
              </View>
            ))}
          </View>
        </>
      )}
      {problem && <ErrorText>{problem}</ErrorText>}
      {open === 'size' && <Button label="Save the size" busy={busy} onPress={saveSize} />}
      {open && <Button label="Cancel" variant="secondary" onPress={() => show(undefined)} />}
    </View>
  );
}
