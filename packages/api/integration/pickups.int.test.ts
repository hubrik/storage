import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  acceptAgreement,
  assignPickup,
  bookCollection,
  bookPickup,
  createCollectionWindow,
  createCustomer,
  getCollectionSlots,
  getMyBookings,
  getMyItem,
  getMyOpenPickup,
  getPickList,
  getLegalDocument,
  getPickupDates,
  getStops,
  groupPickList,
  handOver,
  pullItem,
  receiveItem,
  sendQueueOp,
} from '../src';
import { serviceClient, signedIn } from './setup';

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const newCode = () =>
  Array.from({ length: 8 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');
const jpeg = async () => new TextEncoder().encode('jpeg').buffer as ArrayBuffer;
const DRIVER_ID = '00000000-0000-4000-a000-000000000003';
/** The seeded site. */
const SITE_ID = '10000000-0000-4000-a000-000000000002';
const vancouverDate = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Vancouver' });

async function freeLabels(n: number): Promise<string[]> {
  const codes = Array.from({ length: n }, newCode);
  const { error } = await serviceClient()
    .from('labels')
    .insert(codes.map((code) => ({ code })));
  if (error) throw error;
  return codes;
}

async function freeBinCode(): Promise<string> {
  const admin = serviceClient();
  const { data: bin, error } = await admin
    .from('locations')
    .insert({
      parent_id: (await admin.from('locations').select('id').eq('name', 'C1').single()).data!.id,
      kind: 'bin',
      name: `B-${Date.now().toString().slice(-6)}`,
    })
    .select()
    .single();
  if (error) throw error;
  const [code] = await freeLabels(1);
  await admin
    .from('labels')
    .update({ target_type: 'bin', target_id: bin.id, assigned_at: new Date().toISOString() })
    .eq('code', code!);
  return code!;
}

describe('pickup to collection, end to end', () => {
  it('book, scan at the door, sign off, store, book a collection, pick, hand over', async () => {
    const staff = await signedIn('staff@storage.test');
    const email = `pickup-${Date.now()}@storage.test`;
    const { profile } = await createCustomer(staff, { email, full_name: 'Pat Pickup' });
    await serviceClient().auth.admin.updateUserById(profile.id, { password: 'password123' });
    const customer = await signedIn(email);

    await acceptAgreement(customer, (await getLegalDocument(customer, 'agreement')).version);

    // Book
    const [date] = await getPickupDates(customer, SITE_ID);
    const pickupId = randomUUID();
    const skis = randomUUID();
    const chair = randomUUID();
    await bookPickup(customer, {
      pickupId,
      siteId: SITE_ID,
      date: date!,
      address: '5 Hall St, Nelson',
      things: [
        { id: skis, title: 'Skis', size: 'large' },
        { id: chair, title: 'Chair', size: 'medium' },
      ],
    });
    const open = await getMyOpenPickup(customer, profile.id);
    expect(open?.pickup_items.map((p) => p.item.status)).toEqual(['expected', 'expected']);

    // Assign; the driver sees the stop with the customer's name.
    const admin = await signedIn('admin@storage.test');
    await assignPickup(admin, pickupId, DRIVER_ID);
    const driver = await signedIn('driver@storage.test');
    const stops = await getStops(driver, date!);
    const stop = stops.find((s) => s.id === pickupId);
    expect(stop?.customer?.full_name).toBe('Pat Pickup');

    // Someone else's driver work is refused.
    const jordan = await signedIn('jordan@storage.test');
    const [l1, l2] = await freeLabels(2);
    const refused = await sendQueueOp(
      jordan,
      { kind: 'door_scan', pickupId, itemId: skis, labelCode: l1! },
      jpeg,
    );
    expect(refused).toMatchObject({ ok: false, retry: false });

    // At the door, through the offline queue's sender.
    expect(
      await sendQueueOp(
        driver,
        { kind: 'door_scan', pickupId, itemId: skis, labelCode: l1! },
        jpeg,
      ),
    ).toEqual({ ok: true });
    expect(
      await sendQueueOp(
        driver,
        { kind: 'door_scan', pickupId, itemId: chair, labelCode: l2! },
        jpeg,
      ),
    ).toEqual({ ok: true });
    expect(
      await sendQueueOp(
        driver,
        {
          kind: 'photo',
          photoId: randomUUID(),
          itemId: skis,
          uri: 'x',
          photoKind: 'door_verification',
        },
        jpeg,
      ),
    ).toEqual({ ok: true });
    expect(
      await sendQueueOp(driver, { kind: 'sign_off', pickupId, name: 'Pat', count: 2 }, jpeg),
    ).toEqual({ ok: true });
    expect((await getMyItem(customer, skis)).status).toBe('in_transit');

    // At the unit
    const bin = await freeBinCode();
    await receiveItem(staff, bin, l1!);
    await receiveItem(staff, bin, l2!);
    expect((await getMyItem(customer, skis)).status).toBe('stored');

    // A collection window in three days
    const start = new Date(Date.now() + 3 * 86_400_000);
    start.setUTCMinutes(0, 0, 0);
    await createCollectionWindow(admin, {
      siteId: SITE_ID,
      startsAt: start.toISOString(),
      endsAt: new Date(start.getTime() + 2 * 3_600_000).toISOString(),
      capacity: 20,
    });
    const slot = (await getCollectionSlots(customer, skis)).find(
      (s) => s.starts_at && new Date(s.starts_at).getTime() === start.getTime(),
    );
    expect(slot?.spots_left).toBeGreaterThan(0);
    const bookingId = randomUUID();
    await bookCollection(customer, { bookingId, windowId: slot!.id, itemIds: [skis, chair] });
    expect((await getMyItem(customer, chair)).status).toBe('return_requested');

    // Pick list for that day has exactly these two for this booking, grouped by locker and shelf.
    const list = await getPickList(staff, SITE_ID, vancouverDate(start));
    const mine = list.filter((r) => r.booking_id === bookingId);
    expect(mine.map((r) => r.item_id).sort()).toEqual([skis, chair].sort());
    expect(groupPickList(mine)[0]?.shelves[0]?.shelf).toBe('C1');

    // Not ready yet: cannot go out.
    await expect(handOver(staff, l1!)).rejects.toThrow();
    const svc = serviceClient();
    const { data: shelfLoc } = await svc
      .from('locations')
      .select('id')
      .eq('name', 'A2 collection')
      .single();
    const { data: shelf } = await svc
      .from('labels')
      .select('code')
      .eq('target_id', shelfLoc!.id)
      .is('retired_at', null)
      .single();
    await pullItem(staff, skis, shelf!.code);
    await pullItem(staff, chair, shelf!.code);
    expect((await getMyItem(customer, skis)).status).toBe('ready');
    await handOver(staff, l1!);
    await handOver(staff, l2!);
    expect((await getMyItem(customer, chair)).status).toBe('returned');
    expect(await getMyBookings(customer, profile.id)).toEqual([]);
  });
});
