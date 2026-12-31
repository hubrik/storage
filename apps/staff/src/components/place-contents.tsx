// What is in a bin, or straight on a shelf or floor spot: tap a thing to open it, or add more.
import {
  listPlaceThings,
  photoUrls,
  thingPhoto,
  type PlaceThings,
  type StoredThing,
} from '@storage/api';
import { CUSTOMER_STATUS_LABELS, makeText, type ContainerKind } from '@storage/core';
import { radii, touch } from '@storage/ui';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useLoad } from '@/lib/load';
import { useQueue } from '@/lib/queue';
import { supabase } from '@/lib/supabase';
import { Body, Button, ErrorText, Subheading } from './primitives';
import { SyncBanner } from './sync-banner';
import { themedStyles, useColors } from '@/lib/theme';

const things = (n: number) => `${n} ${n === 1 ? 'thing' : 'things'}`;

const smallPhoto = (thing: StoredThing) => {
  const photo = thingPhoto(thing);
  return photo && (photo.thumb_path ?? photo.storage_path);
};

async function load(
  id: string,
  kind: ContainerKind,
): Promise<PlaceThings & { urls: Record<string, string> }> {
  const found = await listPlaceThings(supabase, id, kind);
  const paths = [...found.things, ...found.arriving].flatMap((t) => smallPhoto(t) ?? []);
  // The list is worth showing without its pictures.
  return { ...found, urls: await photoUrls(supabase, paths).catch(() => ({})) };
}

export function PlaceContents({
  id,
  kind,
  name,
  code,
}: {
  id: string;
  kind: ContainerKind;
  name: string;
  /** Its label. Left out when that was replaced: nothing can be added with it. */
  code?: string;
}) {
  const colors = useColors();
  const { data, error, reload } = useLoad(useCallback(() => load(id, kind), [id, kind]));
  const queue = useQueue();

  // Things just added are sent from the queue: show them as they arrive.
  const queued = queue.entries.length;
  const before = useRef(queued);
  useEffect(() => {
    if (queued < before.current) reload();
    before.current = queued;
  }, [queued, reload]);
  const adding = queue.entries.filter(
    (e) => e.op.kind === 'intake' && e.op.containerCode === code && !e.failed,
  ).length;

  if (!data)
    return error ? (
      <>
        <ErrorText>{error}</ErrorText>
        <Button label="Try again" variant="secondary" onPress={reload} />
      </>
    ) : (
      <ActivityIndicator color={colors.green} />
    );

  const { owner, urls } = data;
  const into = { intoCode: code, intoName: name, intoKind: kind };
  const row = (thing: StoredThing) => (
    <ThingRow key={thing.id} thing={thing} photo={urls[smallPhoto(thing) ?? '']} />
  );
  return (
    <>
      {queue.waiting + queue.failed > 0 && <SyncBanner />}
      {error && <ErrorText>{error}</ErrorText>}
      <Subheading>
        {kind === 'shelf'
          ? data.things.length === 0
            ? 'No things in the locker itself'
            : `${things(data.things.length)} in the locker itself`
          : data.things.length === 0
            ? 'Nothing in it'
            : `${things(data.things.length)} in it`}
      </Subheading>
      {kind === 'shelf' && <Body muted>For what is in a bin here, scan the bin.</Body>}
      {owner && (
        <Body>{`Rented by ${owner.full_name ?? owner.email ?? 'someone with no name saved'}`}</Body>
      )}
      {adding > 0 && <Body muted>{`Adding ${things(adding)}…`}</Body>}
      {data.things.map(row)}
      {data.arriving.length > 0 && (
        <>
          <Subheading>{`${things(data.arriving.length)} arriving in it`}</Subheading>
          <Body muted>Not stored yet. Use Receive a pickup to store them.</Body>
          {data.arriving.map(row)}
        </>
      )}
      {code && (
        <Button
          label="Add things"
          onPress={() =>
            owner
              ? router.push({
                  pathname: '/intake/session',
                  params: {
                    ...into,
                    customerId: owner.id,
                    name: owner.full_name ?? owner.email ?? '',
                  },
                })
              : router.push({ pathname: '/intake', params: into })
          }
        />
      )}
    </>
  );
}

function ThingRow({ thing, photo }: { thing: StoredThing; photo?: string }) {
  const styles = useStyles();
  const title = thing.title ?? 'Unnamed thing';
  const about = [
    makeText({ brand: thing.brand ?? undefined, model: thing.model ?? undefined }),
    thing.status === 'stored' || thing.status === 'in_transit'
      ? ''
      : CUSTOMER_STATUS_LABELS[thing.status],
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={() => router.push({ pathname: '/thing', params: { id: thing.id } })}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
    >
      {photo ? (
        <Image
          source={{ uri: photo, cacheKey: smallPhoto(thing) }}
          style={styles.photo}
          contentFit="cover"
        />
      ) : (
        <View style={styles.photo} />
      )}
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>{title}</Text>
        {about !== '' && <Text style={styles.about}>{about}</Text>}
      </View>
      <Text style={styles.arrow}>›</Text>
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => ({
  row: {
    minHeight: touch.staff,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  photo: { width: 56, height: 56, borderRadius: radii.sm, backgroundColor: colors.soldTint },
  title: { fontSize: 18, fontWeight: '700', color: colors.ink },
  about: { fontSize: 15, color: colors.muted },
  arrow: { fontSize: 26, color: colors.muted, paddingHorizontal: 6 },
}));
