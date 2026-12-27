// The size and the picture of a place: ours, or one at a customer's home.
import type { MapKind, PlaceSize } from '@storage/core';
import { isRoom } from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import type { Location } from './inventory';
import { ActionError } from './pickups';

const PLACE_PHOTOS = 'place-photos';

function check(error: { message: string; code?: string; hint?: string | null } | null) {
  if (error) throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

/** A room has its width and depth on the map; a shelf, bin or spot has its own. */
export const locationSize = (
  l: Pick<
    Location,
    'kind' | 'map_width' | 'map_depth' | 'size_width' | 'size_depth' | 'size_height'
  >,
): PlaceSize => ({
  width: isRoom(l.kind) ? l.map_width : l.size_width,
  depth: isRoom(l.kind) ? l.map_depth : l.size_depth,
  height: l.size_height,
});

export async function setPlaceSize(db: StorageClient, id: string, size: PlaceSize) {
  const { error } = await db.rpc('set_place_size', {
    p_id: id,
    p_width: size.width ?? undefined,
    p_depth: size.depth ?? undefined,
    p_height: size.height ?? undefined,
  });
  check(error);
}

/** Take files away that no place uses. What is left behind when this fails is seen by nobody. */
export async function removePlaceFiles(db: StorageClient, paths: string[]) {
  if (paths.length > 0) await db.storage.from(PLACE_PHOTOS).remove(paths);
}

async function usePhoto(db: StorageClient, id: string, path: string | null) {
  const { data, error } = await db.rpc('set_place_photo', { p_id: id, p_path: path ?? undefined });
  check(error);
  const before = z.string().nullable().parse(data);
  if (before) await removePlaceFiles(db, [before]);
}

/** Send a picture (a JPEG) of a place. It replaces the one it had. */
export async function setPlacePhoto(
  db: StorageClient,
  placeId: string,
  photoId: string,
  jpeg: ArrayBuffer,
) {
  const path = `${placeId}/${photoId}.jpg`;
  const sent = await db.storage
    .from(PLACE_PHOTOS)
    .upload(path, jpeg, { contentType: 'image/jpeg' });
  if (sent.error) throw new ActionError(sent.error.message);
  try {
    await usePhoto(db, placeId, path);
  } catch (e) {
    await removePlaceFiles(db, [path]);
    throw e;
  }
}

export const removePlacePhoto = (db: StorageClient, placeId: string) => usePhoto(db, placeId, null);

/** Short-lived links to pictures of places, by path. Those the caller may not see are left out. */
export async function placePhotoUrls(
  db: StorageClient,
  paths: string[],
  expiresIn = 3600,
): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const { data, error } = await db.storage.from(PLACE_PHOTOS).createSignedUrls(paths, expiresIn);
  if (error) throw error;
  return Object.fromEntries(
    data.flatMap((row) => (row.path && row.signedUrl ? [[row.path, row.signedUrl]] : [])),
  );
}

export type PlaceDetails = { kind: MapKind; size: PlaceSize; photo_path: string | null };

/** For the staff app, which knows only the id of what was scanned. Null when it is gone. */
export async function getPlaceDetails(db: StorageClient, id: string): Promise<PlaceDetails | null> {
  const { data, error } = await db
    .from('locations')
    .select('kind, map_width, map_depth, size_width, size_depth, size_height, photo_path')
    .eq('id', id)
    .maybeSingle();
  check(error);
  if (!data || data.kind === 'region') return null;
  return { kind: data.kind, size: locationSize(data), photo_path: data.photo_path };
}
