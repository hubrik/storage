// What an insurer asks about a thing that nobody else has to know: its serial number, when it was bought,
// and its receipts. Only its owner and who they share it with see these, never the team.
import { boughtSchema } from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';

const RECEIPTS = 'receipts';
/** As in the database. */
export const MOST_RECEIPTS = 10;

export const insuranceDetailsSchema = z.object({
  serialNumber: z.string().trim().max(80),
  bought: boughtSchema.nullable(),
});

/** Both at once: an empty one is emptied. */
export async function setMyInsuranceDetails(
  db: StorageClient,
  itemId: string,
  details: z.input<typeof insuranceDetailsSchema>,
) {
  const d = insuranceDetailsSchema.parse(details);
  const { error } = await db.rpc('set_my_insurance_details', {
    p_item_id: itemId,
    p_serial_number: d.serialNumber,
    p_bought_on: d.bought ?? '',
  });
  if (error) throw new Error(error.message);
}

export const isPdf = (path: string) => path.endsWith('.pdf');

/** "1 receipt". Undefined when there are none. */
export const receiptsText = (count: number) =>
  count > 0 ? `${count} ${count === 1 ? 'receipt' : 'receipts'}` : undefined;

/** Puts a receipt with a thing: a picture as a JPEG, or a PDF. */
export async function addReceipt(
  db: StorageClient,
  itemId: string,
  receipt: { id: string; bytes: ArrayBuffer; kind: 'jpg' | 'pdf' },
) {
  const path = `${itemId}/${receipt.id}.${receipt.kind}`;
  const sent = await db.storage.from(RECEIPTS).upload(path, receipt.bytes, {
    contentType: receipt.kind === 'pdf' ? 'application/pdf' : 'image/jpeg',
  });
  if (sent.error) throw new Error(sent.error.message);
  const { error } = await db.rpc('add_receipt', {
    p_id: receipt.id,
    p_item_id: itemId,
    p_path: path,
  });
  if (error) {
    await db.storage.from(RECEIPTS).remove([path]);
    throw new Error(error.message);
  }
}

/** The file first: while that is still there, it can be tried again. */
export async function removeReceipt(
  db: StorageClient,
  receipt: { id: string; storage_path: string },
) {
  const gone = await db.storage.from(RECEIPTS).remove([receipt.storage_path]);
  if (gone.error) throw new Error(gone.error.message);
  const { error } = await db.rpc('remove_receipt', { p_id: receipt.id });
  if (error) throw new Error(error.message);
}

/** Short-lived links to receipts, by path. */
export async function receiptUrls(
  db: StorageClient,
  paths: readonly string[],
  expiresIn = 3600,
): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const { data, error } = await db.storage
    .from(RECEIPTS)
    .createSignedUrls([...new Set(paths)], expiresIn);
  if (error) throw error;
  return Object.fromEntries(
    data.flatMap((row) => (row.path && row.signedUrl ? [[row.path, row.signedUrl]] : [])),
  );
}
