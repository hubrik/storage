import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bookPickup,
  getPickupDates,
  listPickupPhoto,
  lookupLabel,
  sendQueueOp,
  setAiAllowed,
} from '../src';
import { AnthropicStandIn } from './anthropic-stand-in';
import { accept, newCustomer } from './customers';
import { lastAiUses, serviceClient, signedIn } from './setup';

const claude = new AnthropicStandIn();
const SITE_ID = '10000000-0000-4000-a000-000000000002';
const DRIVER_ID = '00000000-0000-4000-a000-000000000003';
const svc = serviceClient();
const turn = (on: boolean) =>
  svc.from('settings').update({ pickup_photo_lists: on }).eq('id', true);
const code = () =>
  Array.from(
    { length: 8 },
    () => '23456789ABCDEFGHJKMNPQRSTUVWXYZ'[Math.floor(Math.random() * 31)],
  ).join('');
const noPhoto = () => Promise.reject(new Error('no photo'));
const box = { left: 10, top: 20, right: 110, bottom: 220 };
const unknown = { brand: null, model: null, maybe_brand: null, maybe_model: null };
const noCategory = { category: null as string | null, kind: null as string | null };
const seen = (name: string, booking_line: number | null, sure = true, size = 'medium') => ({
  name,
  ...unknown,
  ...noCategory,
  size,
  price: null as number | null,
  replacement: null as number | null,
  sure,
  booking_line,
  box,
});

let pickupId: string;
let bunch: string;
let driver: Awaited<ReturnType<typeof signedIn>>;
let customer: Awaited<ReturnType<typeof newCustomer>>;

const ask = (db = driver, listed: string[] = []) =>
  listPickupPhoto(db, {
    pickupId,
    photo: Buffer.from('gear').toString('base64'),
    width: 1200,
    height: 1600,
    listed,
  });

describe('a pickup listed from one photo', () => {
  beforeAll(async () => {
    await claude.start();
    await turn(true);
    customer = await newCustomer('Lee');
    await accept(customer.db);
    pickupId = randomUUID();
    bunch = randomUUID();
    await bookPickup(customer.db, {
      pickupId,
      siteId: SITE_ID,
      date: (await getPickupDates(customer.db, SITE_ID, 1))[0]!,
      address: '9 Secret Lane, Nelson',
      things: [{ id: bunch, title: 'A bunch of things', size: 'medium' }],
    });
    driver = await signedIn('driver@storage.test');
  });
  afterAll(async () => {
    await turn(false);
    await claude.stop();
  });

  it('is only for the driver who has the pickup, and only when it is on', async () => {
    await expect(ask()).rejects.toThrow('not yours');
    await expect(ask(customer.db)).rejects.toThrow('for drivers');
    await svc.from('pickups').update({ driver_id: DRIVER_ID }).eq('id', pickupId);
    await turn(false);
    await expect(ask()).rejects.toThrow('switched off');
    await turn(true);
    expect(claude.asked).toHaveLength(0);
  });

  it('names a thing for a customer, unless their own places are switched off, but not at a pickup', async () => {
    const own = (pickup: string | null) =>
      listPickupPhoto(customer.db, {
        pickupId: pickup,
        photo: Buffer.from('gear').toString('base64'),
        width: 1200,
        height: 1600,
        listed: [],
        one: true,
      });
    await svc.from('profiles').update({ own_places: false }).eq('id', customer.id);
    await expect(own(null)).rejects.toThrow('for drivers');
    await svc.from('profiles').update({ own_places: true }).eq('id', customer.id);
    claude.answer = { things: [seen('Hammer drill', null)] };
    expect((await own(null)).things.map((t) => t.title)).toEqual(['Hammer drill']);
    expect(await lastAiUses(1)).toMatchObject([
      { kind: 'photo_of_one', asked_by: customer.id, owner_id: customer.id },
    ]);
    await expect(own(pickupId)).rejects.toThrow('for drivers');
    await svc.from('profiles').update({ own_places: false }).eq('id', customer.id);
    claude.asked.length = 0;
  });

  it('leaves out a customer who said no', async () => {
    await setAiAllowed(customer.db, false);
    await expect(ask()).rejects.toThrow('said no to AI');
    await setAiAllowed(customer.db, true);
    expect(claude.asked).toHaveLength(0);
  });

  it('lists each thing, and ties it to the booking', async () => {
    claude.answer = {
      things: [
        {
          ...seen(' Pink climbing rope ', 1),
          brand: ' Petzl ',
          maybe_model: 'Volta',
          price: 79.6,
          replacement: 249,
          category: 'outdoors',
          kind: 'climbing',
        },
        // A kind of another category is left out.
        { ...seen('Yellow stool', null, false, 'large'), category: 'furniture', kind: 'climbing' },
        seen('Nut tool', 7, true, 'small'),
        seen('  ', null),
      ],
    };
    expect(await ask(driver, ['White helmet'])).toEqual({
      things: [
        {
          title: 'Pink climbing rope',
          ...unknown,
          brand: 'Petzl',
          maybe_model: 'Volta',
          size: 'medium',
          estimate: 8000,
          replacement: 24900,
          sorted: { category: 'outdoors', kind: 'climbing' },
          sure: true,
          booked_id: bunch,
          box,
        },
        {
          title: 'Yellow stool',
          ...unknown,
          size: 'large',
          estimate: null,
          replacement: null,
          sorted: { category: 'furniture', kind: null },
          sure: false,
          booked_id: null,
          box,
        },
        // A line that is not on the booking is left out.
        {
          title: 'Nut tool',
          ...unknown,
          size: 'small',
          estimate: null,
          replacement: null,
          sorted: null,
          sure: true,
          booked_id: null,
          box,
        },
      ],
    });
    const sent = JSON.stringify(claude.asked.at(-1));
    expect(sent).toContain('1. A bunch of things');
    expect(sent).toContain('- White helmet');
    expect(sent).not.toContain('Secret Lane');
    expect(sent).not.toContain('Lee');
    expect(await lastAiUses(1)).toMatchObject([
      { kind: 'photo_list', asked_by: DRIVER_ID, owner_id: customer.id },
    ]);
  });

  it('gives back one thing for a photo of one thing', async () => {
    claude.answer = { things: [seen('Red helmet', null), seen('Shelf behind it', null)] };
    const { things } = await listPickupPhoto(driver, {
      pickupId,
      photo: Buffer.from('helmet').toString('base64'),
      width: 1200,
      height: 1600,
      listed: [],
      one: true,
    });
    expect(things.map((t) => t.title)).toEqual(['Red helmet']);
    expect(JSON.stringify(claude.asked.at(-1))).toContain('Return exactly one entry');
  });

  it('says when the AI is paused or busy, and what to do instead', async () => {
    const photo = { pickupId, photo: 'aGVsbWV0', width: 1200, height: 1600, listed: [] };
    const message =
      'You have reached your specified workspace API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.';
    try {
      claude.refuse = { status: 400, type: 'invalid_request_error', message };
      await expect(listPickupPhoto(driver, { ...photo, one: true })).rejects.toThrow(
        'AI help is paused for now. Nothing is wrong with your photo. Type the name yourself.',
      );
      await expect(listPickupPhoto(driver, photo)).rejects.toThrow('Type the list yourself.');
      claude.refuse = { status: 429, type: 'rate_limit_error', message: 'Too many requests' };
      await expect(listPickupPhoto(driver, photo)).rejects.toThrow('The AI is busy right now.');
      claude.refuse = { status: 400, type: 'invalid_request_error', message: 'Bad image' };
      await expect(listPickupPhoto(driver, photo)).rejects.toThrow('No list this time');
    } finally {
      claude.refuse = undefined;
    }
  });

  it('works without a pickup for staff at the unit, and keeps what was read', async () => {
    const staff = await signedIn('staff@storage.test');
    claude.answer = { things: [{ ...seen('Blue helmet', 1), brand: 'Petzl' }] };
    const one = {
      pickupId: null,
      photo: Buffer.from('helmet').toString('base64'),
      width: 1200,
      height: 1600,
      listed: [],
      one: true,
    };
    await expect(listPickupPhoto(driver, one)).rejects.toThrow('staff at the unit');
    await expect(listPickupPhoto(customer.db, one)).rejects.toThrow('for drivers');
    const { things } = await listPickupPhoto(staff, one);
    expect(things).toMatchObject([{ title: 'Blue helmet', brand: 'Petzl', booked_id: null }]);
    expect(await lastAiUses(1)).toMatchObject([{ kind: 'photo_of_one', owner_id: null }]);

    const { data: site } = await svc.from('locations').select('id').eq('name', 'B1').single();
    const { data: bin } = await svc
      .from('locations')
      .insert({ parent_id: site!.id, kind: 'bin', name: `T-${code()}` })
      .select('id')
      .single();
    const binCode = code();
    await svc.from('labels').insert({ code: binCode });
    await staff.rpc('bind_label', {
      p_code: binCode,
      p_target_type: 'bin',
      p_target_id: bin!.id,
    });
    const op = {
      kind: 'intake' as const,
      itemId: randomUUID(),
      containerCode: binCode,
      ownerId: customer.id,
      size: 'small' as const,
      title: 'Blue helmet',
      brand: 'Petzl',
      estimate: 2500,
      sorted: { category: 'bikes', kind: null },
    };
    expect(await sendQueueOp(staff, op, noPhoto)).toEqual({ ok: true });
    expect(await sendQueueOp(staff, op, noPhoto)).toEqual({ ok: true });
    const { data: item } = await customer.db
      .from('items')
      .select('title, status, brand, model, estimated_value, category, category_by')
      .eq('id', op.itemId)
      .single();
    expect(item).toEqual({
      title: 'Blue helmet',
      status: 'stored',
      brand: 'Petzl',
      model: null,
      estimated_value: 2500,
      category: 'bikes',
      category_by: 'ai',
    });
    const { data: fees } = await svc
      .from('ledger_entries')
      .select('amount')
      .eq('ref_id', op.itemId)
      .eq('type', 'intake');
    expect(fees).toEqual([{ amount: 300 }]);
  });

  it('says so when the photo cannot be read', async () => {
    claude.stopReason = 'refusal';
    await expect(ask()).rejects.toThrow('could not be read');
    claude.stopReason = 'end_turn';
  });

  it('packs the list into a new bin, then stores it all with one shelf scan', async () => {
    const bin = code();
    await svc.from('labels').insert({ code: bin });
    const rope = randomUUID();
    const load = {
      kind: 'load_bin' as const,
      loadId: randomUUID(),
      pickupId,
      binCode: bin,
      things: [
        {
          id: bunch,
          title: 'Pink climbing rope',
          size: 'medium' as const,
          brand: 'Petzl',
          estimate: 8000,
          sorted: { category: 'outdoors', kind: 'climbing' },
        },
        { id: rope, title: 'Nut tool', size: 'small' as const },
      ],
    };
    expect(await sendQueueOp(driver, load, noPhoto)).toEqual({ ok: true });
    expect(await sendQueueOp(driver, load, noPhoto)).toEqual({ ok: true });
    expect(
      await sendQueueOp(driver, { ...load, loadId: randomUUID(), binCode: 'ZZZZZZZZ' }, noPhoto),
    ).toMatchObject({ ok: false, retry: false });

    const staff = await signedIn('staff@storage.test');
    expect(await lookupLabel(staff, bin)).toMatchObject({ target_type: 'bin', arriving: 2 });
    const { data: shelf } = await svc
      .from('labels')
      .select('code')
      .eq('target_type', 'shelf')
      .is('retired_at', null)
      .limit(1)
      .single();
    const receive = { kind: 'receive_bin' as const, binCode: bin, shelfCode: shelf!.code };
    expect(await sendQueueOp(staff, receive, noPhoto)).toEqual({ ok: true });
    const { data: things } = await customer.db
      .from('items')
      .select('title, status, brand, estimated_value, kind')
      .in('id', [bunch, rope])
      .order('title');
    expect(things).toEqual([
      { title: 'Nut tool', status: 'stored', brand: null, estimated_value: null, kind: null },
      {
        title: 'Pink climbing rope',
        status: 'stored',
        brand: 'Petzl',
        estimated_value: 8000,
        kind: 'climbing',
      },
    ]);
    const { data: fees } = await svc
      .from('ledger_entries')
      .select('amount')
      .eq('customer_id', customer.id)
      .eq('type', 'intake')
      .order('amount');
    // The helmet from the unit, one fee for the packed bin, and the pickup.
    expect(fees).toEqual([{ amount: 300 }, { amount: 1000 }, { amount: 2000 }]);
  });
});
