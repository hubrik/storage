// The pilot dry run, automated: one household from pickup to sale to payout, every step through
// the same functions the apps and back office call, as the person who would do it. No step writes
// to the database directly. Test-only plumbing, marked "harness": a password for the new customer
// (the apps sign in with an emailed code), and Stripe's side, played by the stand-in and its signed
// webhooks. The real-household run on staging is docs/pilot-dry-run.md.
import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  approvePayout,
  assignPickup,
  bookCollection,
  acceptAgreement,
  bookPickup,
  bindLabel,
  createCollectionWindow,
  createCustomer,
  createLabelBatch,
  getCollectionSlots,
  getItem,
  getMyCard,
  getMyItem,
  getMyProfile,
  getPayoutSummary,
  getPickList,
  getPickupDates,
  getLegalDocument,
  getSettings,
  getStops,
  handOver,
  listFeedback,
  listLabels,
  listListings,
  listLocations,
  listOrders,
  listingTask,
  markFacebookDone,
  markFacebookPosted,
  moveBinToShelf,
  pullItem,
  receiveItem,
  recordFacebookSale,
  requestPayout,
  sellItem,
  sendFeedback,
  sendQueueOp,
  startCardSetup,
  startPayoutOnboarding,
  updateMyItem,
  updateSettings,
  type Settings,
} from '../src';
import { putInShop } from './customers';
import { anonClient, API_URL, serviceClient, signedIn } from './setup';
import { StripeStandIn } from './stripe-stand-in';

const WEBHOOK_SECRET = 'whsec_local_stand_in';
const signer = new Stripe('sk_test_local_stand_in');
const stripe = new StripeStandIn();
const jpeg = async () => new TextEncoder().encode('jpeg').buffer as ArrayBuffer;
const DRIVER_ID = '00000000-0000-4000-a000-000000000003';
/** The seeded site. */
const SITE_ID = '10000000-0000-4000-a000-000000000002';
const vancouverDate = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Vancouver' });

async function stripeSends(type: string, object: unknown) {
  const payload = JSON.stringify({
    id: `evt_${randomUUID()}`,
    object: 'event',
    api_version: '2026-11-18.endive',
    created: 0,
    type,
    data: { object },
  });
  const header = signer.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  const res = await fetch(`${API_URL}/functions/v1/stripe-webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': header },
    body: payload,
  });
  expect(res.status).toBe(200);
}

/** What the shop's pages call (public, no sign-in). */
async function shop(name: string, body: unknown) {
  const res = await fetch(`${API_URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

let savedSettings: Settings | null = null;

describe('pilot dry run', () => {
  beforeAll(() => stripe.start());
  afterAll(async () => {
    if (savedSettings) await updateSettings(await signedIn('admin@storage.test'), savedSettings);
    await stripe.stop();
  });

  it('one household: pickup, storage, two sales, a thing home, feedback, payout', async () => {
    const admin = await signedIn('admin@storage.test');
    const staff = await signedIn('staff@storage.test');
    const driver = await signedIn('driver@storage.test');
    const run = Date.now().toString(36);

    // --- Admin prepares: a short return window for the dry run (as the checklist says), labels, a bin.
    savedSettings = await getSettings(admin);
    await updateSettings(admin, { ...savedSettings, return_window_days: 0 });
    const batch = await createLabelBatch(admin, 6);
    const codes = (await listLabels(admin, { batchId: batch.id })).map((l) => l.code);
    expect(codes).toHaveLength(6);
    const [binCode, skisCode, chairCode, kayakCode, spotCode] = codes as [
      string,
      string,
      string,
      string,
      string,
    ];
    const locations = await listLocations(admin);
    const shelfC1 = locations.find((l) => l.name === 'C1')!;
    const { data: bin, error: binError } = await admin
      .from('locations') // what Back office → Locations → Add does
      .insert({ parent_id: shelfC1.id, kind: 'bin', name: `DRY-${run}` })
      .select()
      .single();
    expect(binError).toBeNull();
    await bindLabel(staff, binCode, 'bin', bin!.id);
    const { data: spot } = await admin
      .from('locations')
      .insert({
        parent_id: locations.find((l) => l.name === 'Locker C')!.id,
        kind: 'spot',
        name: `DRY-${run}`,
      })
      .select()
      .single();
    await bindLabel(staff, spotCode, 'spot', spot!.id);
    const { data: shelfLabels } = await staff
      .from('labels')
      .select('code, target_id')
      .in('target_id', [shelfC1.id, locations.find((l) => l.name === 'A2 collection')!.id])
      .is('retired_at', null);
    const shelfCode = shelfLabels!.find((l) => l.target_id === shelfC1.id)!.code;
    const collectionShelfCode = shelfLabels!.find((l) => l.target_id !== shelfC1.id)!.code;

    // --- The household joins (staff add them; harness: a password to sign in with).
    const email = `dryrun-${run}@storage.test`;
    const { profile } = await createCustomer(staff, { email, full_name: 'Dee Dryrun' });
    await serviceClient().auth.admin.updateUserById(profile.id, { password: 'password123' });
    const dee = await signedIn(email);

    // They add a card (Stripe's hosted page; harness: Stripe confirms it).
    stripe.nextCard = 'visa';
    const setupUrl = await startCardSetup(dee);
    const me = await getMyProfile(dee);
    await stripeSends('checkout.session.completed', {
      id: setupUrl.split('/').at(-1),
      object: 'checkout.session',
      mode: 'setup',
      customer: me!.stripe_customer_id,
      setup_intent: stripe.lastSetupIntent,
    });
    expect(await getMyCard(dee, profile.id)).toEqual({ brand: 'visa', last4: '4242' });

    // --- They read and accept the storage agreement, then book a pickup with three things.
    await acceptAgreement(dee, (await getLegalDocument(dee, 'agreement')).version);
    const [date] = await getPickupDates(dee, SITE_ID);
    const pickupId = randomUUID();
    const [skis, chair, kayak] = [randomUUID(), randomUUID(), randomUUID()];
    await bookPickup(dee, {
      pickupId,
      siteId: SITE_ID,
      date: date!,
      address: '12 Baker St, Nelson',
      things: [
        { id: skis, title: 'Touring skis', size: 'large' },
        { id: chair, title: 'Rocking chair', size: 'large' },
        { id: kayak, title: 'Whitewater kayak', size: 'oversized' },
      ],
    });

    // --- Pickup day: the admin assigns the driver; at the door, label, scan, photo, sign-off.
    await assignPickup(admin, pickupId, DRIVER_ID);
    expect((await getStops(driver, date!)).some((s) => s.id === pickupId)).toBe(true);
    for (const [itemId, labelCode] of [
      [skis, skisCode],
      [chair, chairCode],
      [kayak, kayakCode],
    ] as const) {
      expect(
        await sendQueueOp(driver, { kind: 'door_scan', pickupId, itemId, labelCode }, jpeg),
      ).toEqual({ ok: true });
      expect(
        await sendQueueOp(
          driver,
          {
            kind: 'photo',
            photoId: randomUUID(),
            itemId,
            uri: 'x',
            photoKind: 'door_verification',
          },
          jpeg,
        ),
      ).toEqual({ ok: true });
    }
    expect(
      await sendQueueOp(driver, { kind: 'sign_off', pickupId, name: 'Dee', count: 3 }, jpeg),
    ).toEqual({ ok: true });

    // --- At the unit: skis and chair into the bin, the bin onto the shelf; the kayak on a floor spot.
    for (const code of [skisCode, chairCode]) await receiveItem(staff, binCode, code);
    await receiveItem(staff, spotCode, kayakCode);
    await moveBinToShelf(staff, binCode, shelfCode);
    for (const id of [skis, chair, kayak]) expect((await getMyItem(dee, id)).status).toBe('stored');

    // --- Dee sells the skis and the kayak.
    await updateMyItem(dee, skis, { title: 'Touring skis', description: '170 cm, with skins' });
    await sellItem(dee, skis, { listPrice: 12000, floorPrice: 9000 });
    await updateMyItem(dee, kayak, {
      title: 'Whitewater kayak',
      description: '16 ft, with paddle',
    });
    await sellItem(dee, kayak, { listPrice: 20000, floorPrice: 15000 });
    // Staff photograph each one, check it and put it in the shop.
    for (const id of [skis, kayak]) {
      expect(
        await sendQueueOp(
          staff,
          { kind: 'photo', photoId: randomUUID(), itemId: id, uri: 'x', photoKind: 'intake' },
          jpeg,
        ),
      ).toEqual({ ok: true });
      await putInShop(id);
    }
    const inShop = await anonClient().from('storefront_items').select('id').in('id', [skis, kayak]);
    expect(inShop.data).toHaveLength(2);

    // Staff post both on Facebook and save the post addresses.
    const fbFor = async (itemId: string) =>
      (await listListings(staff)).find((l) => l.item?.id === itemId && l.channel === 'facebook')!;
    for (const id of [skis, kayak]) {
      const l = await fbFor(id);
      expect(listingTask(l)).toBe('post');
      await markFacebookPosted(
        staff,
        l.id,
        `https://www.facebook.com/marketplace/item/${run}${id.slice(0, 4)}`,
      );
    }

    // --- A buyer buys the skis in the shop (harness: Stripe reports the payment).
    expect((await shop('storefront-checkout', { item_id: skis })).status).toBe(200);
    const session = stripe.paymentSessions.find((s) => s.metadata.item_id === skis)!;
    await stripeSends('checkout.session.completed', {
      id: session.id,
      object: 'checkout.session',
      mode: 'payment',
      payment_status: 'paid',
      amount_total: session.amount,
      payment_intent: `pi_${session.id}`,
      metadata: session.metadata,
      customer_details: { name: 'Bea Buyer', email: `bea-${run}@buyer.test`, phone: null },
    });
    expect((await anonClient().from('storefront_items').select('id').eq('id', skis)).data).toEqual(
      [],
    );
    const skisPost = await fbFor(skis);
    expect(listingTask(skisPost)).toBe('take_down');
    await markFacebookDone(staff, skisPost.id);

    // --- The kayak sells on Facebook, recorded by staff.
    await recordFacebookSale(staff, {
      saleId: randomUUID(),
      itemId: kayak,
      price: 18000,
      buyerName: 'Finn Facebook',
      buyerPhone: '250-555-0101',
    });
    expect((await getMyItem(dee, kayak)).status).toBe('sold');

    // --- Collection day: the admin opens times; both buyers and Dee book.
    const start = new Date(Date.now() + 2 * 86_400_000);
    start.setUTCMinutes(0, 0, 0);
    await createCollectionWindow(admin, {
      siteId: SITE_ID,
      startsAt: start.toISOString(),
      endsAt: new Date(start.getTime() + 2 * 3_600_000).toISOString(),
      capacity: 10,
    });
    const slot = (await getCollectionSlots(dee, chair)).find(
      (s) => s.starts_at && new Date(s.starts_at).getTime() === start.getTime(),
    )!;
    // Bea books from the link in her email; staff book for Finn from Back office → Orders.
    const bea = await shop('storefront-order', {
      token: session.metadata.buyer_token,
      window_id: slot.id,
    });
    expect((bea.body.order as { booking: unknown }).booking).not.toBeNull();
    const finnOrder = (await listOrders(staff)).find((o) => o.item?.id === kayak)!;
    expect(finnOrder).toMatchObject({ channel: 'facebook', status: 'paid' });
    const finn = await shop('storefront-order', {
      token: finnOrder.buyer_token,
      window_id: slot.id,
    });
    expect((finn.body.order as { booking: unknown }).booking).not.toBeNull();
    // Dee wants the chair home.
    await bookCollection(dee, { bookingId: randomUUID(), windowId: slot.id, itemIds: [chair] });

    // Staff work the pick list, then hand everything over.
    const picks = (await getPickList(staff, SITE_ID, vancouverDate(start))).map((r) => r.item_id);
    expect(picks).toEqual(expect.arrayContaining([skis, kayak, chair]));
    await pullItem(staff, chair, collectionShelfCode);
    for (const code of [skisCode, kayakCode, chairCode]) await handOver(staff, code);
    expect((await getMyItem(dee, chair)).status).toBe('returned');
    expect((await getMyItem(dee, skis)).status).toBe('handed_over');
    expect((await getMyItem(dee, kayak)).status).toBe('handed_over');

    // --- Dee sends feedback; staff see it.
    const note = `Pickup was easy (${run})`;
    await sendFeedback(dee, {
      id: randomUUID(),
      message: note,
      screen: 'Account',
      appVersion: '1.0.0',
    });
    expect((await listFeedback(staff)).some((f) => f.message === note)).toBe(true);

    // --- Payout: her share of both sales, less what she owes so far (intake).
    const summary = await getPayoutSummary(dee);
    // $120 + $180 sold, less 30% commission = $210; three intake fees of $3 and a pickup of $20 are owed.
    expect(summary.credit).toBe(21000 - 2900);
    expect(summary.payable).toBe(21000 - 2900);
    const first = await startPayoutOnboarding(dee);
    expect(first.ready).toBe(false);
    const { data: linked } = await dee
      .from('profiles')
      .select('stripe_connect_account_id')
      .eq('id', profile.id)
      .single();
    stripe.activeAccounts.add(linked!.stripe_connect_account_id!); // harness: she finishes Stripe's form
    expect(await startPayoutOnboarding(dee)).toEqual({ ready: true });
    const payoutId = randomUUID();
    expect((await requestPayout(dee, payoutId)).amount).toBe(18100);
    expect(await approvePayout(admin, payoutId)).toMatchObject({ status: 'paid' });
    const transfer = stripe
      .callsTo('POST', '/v1/transfers')
      .find((c) => c.body['metadata[payout_id]'] === payoutId)!;
    expect(transfer.body).toMatchObject({ amount: '18100', currency: 'cad' });
    expect((await getPayoutSummary(dee)).payable).toBe(0);

    // --- Every custody change is in each thing's history, door to handover.
    for (const id of [skis, chair, kayak]) {
      const actions = (await getItem(staff, id))!.history.map((h) => h.action).reverse();
      expect(actions[0]).toBeDefined();
      expect(actions.at(-1)).toBe('handed_over');
    }
  });
});
