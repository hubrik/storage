// Photos that go along with what someone writes to a host, or a host to them.
import { addHostPhoto, HOST_PHOTOS_MAX } from '@storage/api';
import { radii } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import { Image } from 'expo-image';
import { useState } from 'react';
import { View } from 'react-native';
import { Body, Button, Outcome } from '@/components/primitives';
import { pickPhoto } from '@/lib/photos';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export type HostPhoto = { path: string; uri: string };

export function HostPhotos({
  photos,
  onAdd,
  hint,
  alt,
}: {
  photos: HostPhoto[];
  onAdd: (photo: HostPhoto) => void;
  hint: string;
  alt: string;
}) {
  const me = useSession().session?.user.id;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function add(source: 'camera' | 'library') {
    if (!me) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const jpeg = await pickPhoto(source);
      if (!jpeg) return;
      const path = await addHostPhoto(supabase, { userId: me, id: Crypto.randomUUID(), jpeg });
      const { data } = await supabase.storage.from('host-photos').createSignedUrl(path, 3600);
      onAdd({ path, uri: data?.signedUrl ?? '' });
    } catch (e) {
      setProblem(plainError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <HostPhotoRow uris={photos.map((p) => p.uri)} alt={alt} />
      {photos.length < HOST_PHOTOS_MAX && (
        <>
          <Body muted>{hint}</Body>
          <Button
            label="Take a photo"
            variant="secondary"
            busy={busy}
            onPress={() => void add('camera')}
          />
          <Button
            label="Choose a photo"
            variant="secondary"
            busy={busy}
            onPress={() => void add('library')}
          />
        </>
      )}
      {problem && <Outcome text={problem} />}
    </>
  );
}

export function HostPhotoRow({ uris, alt }: { uris: string[]; alt: string }) {
  if (uris.length === 0) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {uris.map((uri, i) => (
        <Image
          key={`${i} ${uri}`}
          source={{ uri }}
          accessibilityLabel={`Photo ${i + 1} ${alt}`}
          style={{ width: 96, height: 96, borderRadius: radii.sm }}
        />
      ))}
    </View>
  );
}
