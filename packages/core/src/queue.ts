import { z } from 'zod';

/**
 * Offline work queue for the staff app.
 * Every operation carries ids chosen on the phone, so sending it twice changes nothing.
 * The queue runs oldest first and stops at the first operation that cannot be sent yet,
 * so later work (a photo, a shelf move) never overtakes the item it depends on.
 */

const sizeSchema = z.enum(['small', 'medium', 'large', 'oversized']);

export const intakeOpSchema = z.object({
  kind: z.literal('intake'),
  itemId: z.uuid(),
  containerCode: z.string().min(1),
  ownerId: z.uuid(),
  size: sizeSchema,
  title: z.string().max(200).optional(),
  itemLabelCode: z.string().optional(),
});

export const photoOpSchema = z.object({
  kind: z.literal('photo'),
  photoId: z.uuid(),
  itemId: z.uuid(),
  /** Local file on the phone. */
  uri: z.string().min(1),
});

export const moveBinOpSchema = z.object({
  kind: z.literal('move_bin'),
  binCode: z.string().min(1),
  shelfCode: z.string().min(1),
});

export const queueOpSchema = z.discriminatedUnion('kind', [
  intakeOpSchema,
  photoOpSchema,
  moveBinOpSchema,
]);
export type QueueOp = z.infer<typeof queueOpSchema>;

export const queueEntrySchema = z.object({
  id: z.string().min(1),
  op: queueOpSchema,
  createdAt: z.string(),
  attempts: z.number().int().min(0),
  lastError: z.string().optional(),
  /** Set when the server refused the operation outright; a person has to look at it. */
  failed: z.boolean().default(false),
});
export type QueueEntry = z.infer<typeof queueEntrySchema>;

export const queueSchema = z.array(queueEntrySchema);

export function enqueue(
  queue: readonly QueueEntry[],
  id: string,
  op: QueueOp,
  now = new Date(),
): QueueEntry[] {
  if (queue.some((e) => e.id === id)) return [...queue];
  return [
    ...queue,
    { id, op: queueOpSchema.parse(op), createdAt: now.toISOString(), attempts: 0, failed: false },
  ];
}

/** What happened when one operation was sent. */
export type SendResult =
  | { ok: true }
  /** No signal, a timeout or a server hiccup: keep it and try again later. */
  | { ok: false; retry: true; error: string }
  /** The server said no (bad label, wrong customer): park it for a person. */
  | { ok: false; retry: false; error: string };

export type DrainReport = { queue: QueueEntry[]; sent: number; stoppedBy?: string };

/**
 * Send queued operations in order until one cannot be sent.
 * A refused operation is parked (failed) along with every later operation for the same item,
 * so nothing that depends on it is sent; the rest keep going.
 */
export async function drainQueue(
  queue: readonly QueueEntry[],
  send: (op: QueueOp) => Promise<SendResult>,
): Promise<DrainReport> {
  let current = [...queue];
  let sent = 0;
  const blockedItems = new Set<string>();

  for (const entry of queue) {
    if (entry.failed) {
      const item = itemOf(entry.op);
      if (item) blockedItems.add(item);
      continue;
    }
    const item = itemOf(entry.op);
    if (item && blockedItems.has(item)) {
      current = replace(current, {
        ...entry,
        failed: true,
        lastError: 'Waiting on an earlier step for this item',
      });
      continue;
    }
    const result = await send(entry.op);
    if (result.ok) {
      current = current.filter((e) => e.id !== entry.id);
      sent += 1;
      continue;
    }
    const updated = { ...entry, attempts: entry.attempts + 1, lastError: result.error };
    if (result.retry) {
      current = replace(current, updated);
      return { queue: current, sent, stoppedBy: result.error };
    }
    current = replace(current, { ...updated, failed: true });
    if (item) blockedItems.add(item);
  }
  return { queue: current, sent };
}

/** Put a parked operation back in line, e.g. after staff fixed the label. */
export function retryEntry(queue: readonly QueueEntry[], id: string): QueueEntry[] {
  return queue.map((e) => (e.id === id ? { ...e, failed: false, lastError: undefined } : e));
}

export function discardEntry(queue: readonly QueueEntry[], id: string): QueueEntry[] {
  return queue.filter((e) => e.id !== id);
}

export function queueSummary(queue: readonly QueueEntry[]) {
  return {
    waiting: queue.filter((e) => !e.failed).length,
    failed: queue.filter((e) => e.failed).length,
  };
}

function itemOf(op: QueueOp): string | undefined {
  return op.kind === 'move_bin' ? undefined : op.itemId;
}

function replace(queue: QueueEntry[], entry: QueueEntry): QueueEntry[] {
  return queue.map((e) => (e.id === entry.id ? entry : e));
}
