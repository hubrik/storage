'use client';
import {
  addHostPhoto,
  addMyPhoto,
  addReceipt,
  addShopPhoto,
  receiptPdfProblem,
  setPlacePhoto,
} from '@storage/api';
import { createClient } from './supabase/client';

const MAX_EDGE = 1600;

/**
 * Shrink a picture the way the staff app does (1600 px, JPEG 70%). Drawing it again also drops
 * what the camera wrote into the file, such as where it was taken: a shop photo becomes public.
 */
const toJpeg = async (file: File): Promise<Blob> => (await shrink(file)).jpeg;

const fits = (width: number, height: number) => {
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
};

/** With its size afterwards, which the AI that reads it has to know. */
export async function shrink(
  file: File,
  size: typeof fits = fits,
): Promise<{ jpeg: Blob; width: number; height: number }> {
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) throw new Error(`Could not read ${file.name}. Use a JPEG or PNG picture.`);
  const canvas = document.createElement('canvas');
  const { width, height } = size(picture.width, picture.height);
  canvas.width = width;
  canvas.height = height;
  const draw = canvas.getContext('2d');
  if (!draw) throw new Error('This browser cannot prepare the picture.');
  // JPEG has no see-through: without this, clear parts of a PNG turn black.
  draw.fillStyle = '#fff';
  draw.fillRect(0, 0, canvas.width, canvas.height);
  draw.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.7));
  if (!jpeg) throw new Error('This browser cannot prepare the picture.');
  return { jpeg, width, height };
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
  await sendMyPhoto(itemId, await toJpeg(file));
}

/** One that is shrunk already. */
export async function sendMyPhoto(itemId: string, jpeg: Blob) {
  await addMyPhoto(createClient(), itemId, crypto.randomUUID(), await jpeg.arrayBuffer());
}

/** A receipt, as a picture or a PDF. */
export async function uploadReceipt(itemId: string, file: File) {
  const id = crypto.randomUUID();
  if (file.type !== 'application/pdf') {
    const bytes = await (await toJpeg(file)).arrayBuffer();
    return addReceipt(createClient(), itemId, { id, bytes, kind: 'jpg' });
  }
  if (file.size > 15 * 1024 * 1024) throw new Error('That PDF is over 15 MB. Use a smaller one.');
  const bytes = await file.arrayBuffer();
  const problem = await receiptPdfProblem(bytes);
  if (problem) throw new Error(problem);
  await addReceipt(createClient(), itemId, { id, bytes, kind: 'pdf' });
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
