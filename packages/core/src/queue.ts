import { z } from 'zod';

/**
 * Offline work queue for the staff app.
 * Every operation carries ids chosen on the phone, so sending it twice changes nothing.
 * The queue runs oldest first and stops at the first operation that cannot be sent yet,
 * so later work (a photo, a shelf move) never overtakes the item it depends on.
 */

const sizeSchema = z.enum(['small', 'medium', 'large', 'oversized']);

/** Read on the thing, or confirmed by a person. Never a guess. */
const makeShape = {
  brand: z.string().max(60).optional(),
  model: z.string().max(80).optional(),
};
/** What it would sell for second-hand, in cents, as estimated from its photo. */
const estimate = z.number().int().min(0).max(10_000_000).optional();
/** What it would cost to buy again, new, in cents, from its photo. */
const replacement = estimate;
/** The category and kind read from its photo. */
const sorted = z
  .object({ category: z.string().max(60), kind: z.string().max(60).nullable() })
  .optional();

export const intakeOpSchema = z.object({
  kind: z.literal('intake'),
  itemId: z.uuid(),
  containerCode: z.string().min(1),
  ownerId: z.uuid(),
  size: sizeSchema,
  title: z.string().max(200).optional(),
  itemLabelCode: z.string().optional(),
  ...makeShape,
  estimate,
  replacement,
  sorted,
});

export const photoOpSchema = z.object({
  kind: z.literal('photo'),
  photoId: z.uuid(),
  itemId: z.uuid(),
  /** Local file on the phone. */
  uri: z.string().min(1),
  /** Intake photo at the unit, or the driver's verification photo at the door. */
  photoKind: z.enum(['intake', 'door_verification']).optional(),
});

export const moveBinOpSchema = z.object({
  kind: z.literal('move_bin'),
  binCode: z.string().min(1),
  shelfCode: z.string().min(1),
});

/** At a customer's door: label a thing and scan it. A new itemId with a title adds an unlisted thing. */
export const doorScanOpSchema = z.object({
  kind: z.literal('door_scan'),
  pickupId: z.uuid(),
  itemId: z.uuid(),
  labelCode: z.string().min(1),
  title: z.string().max(120).optional(),
  size: sizeSchema.optional(),
  ...makeShape,
  estimate,
  replacement,
  sorted,
});

/** At a customer's door: everything on a list goes into one bin. */
export const loadBinOpSchema = z.object({
  kind: z.literal('load_bin'),
  loadId: z.uuid(),
  pickupId: z.uuid(),
  binCode: z.string().min(1),
  things: z
    .array(
      z.object({
        id: z.uuid(),
        title: z.string().min(1).max(120),
        size: sizeSchema,
        ...makeShape,
        estimate,
        replacement,
        sorted,
      }),
    )
    .min(1)
    .max(100),
});

/** At the unit: a bin packed at the door goes on its shelf, which stores what is in it. */
export const receiveBinOpSchema = z.object({
  kind: z.literal('receive_bin'),
  binCode: z.string().min(1),
  shelfCode: z.string().min(1),
});

/** The customer signs off on the count. Sent after the scans before it. */
export const signOffOpSchema = z.object({
  kind: z.literal('sign_off'),
  pickupId: z.uuid(),
  name: z.string().min(1).max(120),
  count: z.number().int().min(1),
});

/** At the unit: an arriving thing is scanned into a bin, or onto a shelf or floor spot. */
export const receiveOpSchema = z.object({
  kind: z.literal('receive'),
  containerCode: z.string().min(1),
  itemCode: z.string().min(1),
});

export const queueOpSchema = z.discriminatedUnion('kind', [
  receiveOpSchema,
  intakeOpSchema,
  photoOpSchema,
  moveBinOpSchema,
  doorScanOpSchema,
  loadBinOpSchema,
  receiveBinOpSchema,
  signOffOpSchema,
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
      for (const item of itemsOf(entry.op)) blockedItems.add(item);
      continue;
    }
    const items = itemsOf(entry.op);
    if (items.some((item) => blockedItems.has(item))) {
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
    for (const item of items) blockedItems.add(item);
  }
  return { queue: current, sent };
}

/** Put a parked operation back in line, e.g. after staff fixed the label. */
export function retryEntry(queue: readonly QueueEntry[], id: string): QueueEntry[] {
  return queue.map((e) => (e.id === id ? { ...e, failed: false, lastError: undefined } : e));
}

/** The things a step at the door says were picked up. */
export function scannedBy(op: QueueOp): string[] {
  if (op.kind === 'door_scan') return [op.itemId];
  return op.kind === 'load_bin' ? op.things.map((t) => t.id) : [];
}

/** Give up on one step. A door scan takes the photos of its things with it: they have no use alone. */
export function discardEntry(queue: readonly QueueEntry[], id: string): QueueEntry[] {
  const gone = queue.find((e) => e.id === id);
  const things = new Set(gone ? scannedBy(gone.op) : []);
  return queue.filter((e) => e.id !== id && !(e.op.kind === 'photo' && things.has(e.op.itemId)));
}

/**
 * The queue after a send. Someone can remove, retry or add a step while it runs, and what they did
 * wins: a removed step must not come back.
 */
export function settleQueue(
  before: readonly QueueEntry[],
  after: readonly QueueEntry[],
  current: readonly QueueEntry[],
): QueueEntry[] {
  return current.flatMap((entry) => {
    const was = before.find((e) => e.id === entry.id);
    if (!was || (was.failed && !entry.failed)) return [entry];
    const now = after.find((e) => e.id === entry.id);
    return now ? [now] : [];
  });
}

export function queueSummary(queue: readonly QueueEntry[]) {
  return {
    waiting: queue.filter((e) => !e.failed).length,
    failed: queue.filter((e) => e.failed).length,
  };
}

function itemsOf(op: QueueOp): string[] {
  switch (op.kind) {
    case 'move_bin':
    case 'receive_bin':
    case 'sign_off':
      return [];
    case 'receive':
      return [op.itemCode];
    case 'load_bin':
      return op.things.map((t) => t.id);
    default:
      return [op.itemId];
  }
}

function replace(queue: QueueEntry[], entry: QueueEntry): QueueEntry[] {
  return queue.map((e) => (e.id === entry.id ? entry : e));
}
