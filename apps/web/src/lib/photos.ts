'use client';
import { addHostPhoto, addMyPhoto, addShopPhoto, setPlacePhoto } from '@storage/api';
import { createClient } from './supabase/client';

const MAX_EDGE = 1600;

/**
 * Shrink a picture the way the staff app does (1600 px, JPEG 70%). Drawing it again also drops
 * what the camera wrote into the file, such as where it was taken: a shop photo becomes public.
 */
async function toJpeg(file: File): Promise<Blob> {
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) throw new Error(`Could not read ${file.name}. Use a JPEG or PNG picture.`);
  const scale = Math.min(1, MAX_EDGE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const draw = canvas.getContext('2d');
  if (!draw) throw new Error('This browser cannot prepare the picture.');
  // JPEG has no see-through: without this, clear parts of a PNG turn black.
  draw.fillStyle = '#fff';
  draw.fillRect(0, 0, canvas.width, canvas.height);
  draw.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.7));
  if (!jpeg) throw new Error('This browser cannot prepare the picture.');
  return jpeg;
}

/** Straight from the browser to storage, so a big picture never passes through the web server. */
export async function uploadShopPhoto(itemId: string, file: File) {
  await addShopPhoto(createClient(), {
    itemId,
    photoId: crypto.randomUUID(),
    jpeg: await toJpeg(file),
  });
}

/** The same, for a customer's own photo of their thing. */
export async function uploadMyPhoto(itemId: string, file: File) {
  const jpeg = await toJpeg(file);
  await addMyPhoto(createClient(), itemId, crypto.randomUUID(), await jpeg.arrayBuffer());
}

/** The picture of a place. It replaces the one it had. */
export async function uploadPlacePhoto(placeId: string, file: File) {
  const jpeg = await toJpeg(file);
  await setPlacePhoto(createClient(), placeId, crypto.randomUUID(), await jpeg.arrayBuffer());
}

/** Of what someone wants to store with a host, before they ask. Answers where it is kept. */
export async function uploadHostPhoto(userId: string, file: File): Promise<string> {
  const jpeg = await toJpeg(file);
  return addHostPhoto(createClient(), { userId, id: crypto.randomUUID(), jpeg });
}
