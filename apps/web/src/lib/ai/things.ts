import 'server-only';
import {
  bookCollection,
  bringHome,
  cancelCollection,
  cancelOwnThingSale,
  categoryName,
  closeSort,
  describeItem,
  ebayCategories,
  ebayPage,
  ebayQuestions,
  ebayTerms,
  factsOf,
  galleryPhotos,
  giveBlocked,
  giveDetail,
  giveThing,
  HERE,
  homeSaleOf,
  homeSaleState,
  homeSaleWords,
  homeSellerGets,
  getCollectionSlots,
  getHomeSaleRules,
  getItemSite,
  getMyBookings,
  getMyItem,
  getOwnEbay,
  getOwnEbayListing,
  getSaleRules,
  getSorting,
  getThingsToRetrieve,
  itemName,
  keepStored,
  listCategories,
  listMarketplaces,
  listItemsAtHome,
  listMyItems,
  listOnOwnEbay,
  listOwnThing,
  listOwnPlaces,
  listPhoto,
  listSameWords,
  listSites,
  listStuff,
  marketName,
  moveCollection,
  photoUrls,
  postOwnThing,
  placeName,
  saveThingDetails,
  sellerShare,
  sellItem,
  sellOwnThing,
  sendOwnThing,
  setMyMainPhoto,
  shippingText,
  sortMyThings,
  sortNews,
  STUFF_GROUPS,
  suggestDetails,
  tagThings,
  takeOffOwnEbay,
  thingDetailsSchema,
  undoOwnSale,
  unlistOwnThing,
  unpostOwnThing,
  whosePlace,
  whoseThing,
  whoseThings,
  withdrawItem,
  wordsOf,
  valuesOf,
  type Category,
  type MyItem,
} from '@storage/api';
import {
  ALL_STUFF,
  boughtSchema,
  filterStuff,
  findThings,
  formatCents,
  itemConditionSchema,
  OFFICE_TZ,
  placeLine,
  priceToPost,
  searchable,
  sortStuff,
  STUFF_SORTS,
  THING_TAGS,
  totalWorth,
  windowLabel,
  wordsToPost,
  type OwnPlace,
} from '@storage/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { addTool, dollars, OF, ownerOf, page, toCents, WithImage, type Asker } from './tool';

const id = z.uuid().describe('The id of the thing, from find_things');
const size = z.enum(['small', 'medium', 'large', 'oversized']);

/** The buyer's address stays on the page: it is not ours to give to an AI. */
function soldInShop(item: MyItem) {
  const sale = homeSaleOf(item);
  if (!sale) return undefined;
  const { title, next } = homeSaleWords(sale);
  return {
    how_it_is: title,
    next,
    buyer_says: homeSaleState(sale) === 'problem' ? sale.problem : undefined,
    address_and_tracking: page(`/stuff/${item.id}`),
  };
}

/** A thing the way its owner sees it in a list. */
const inList = (item: MyItem, places: OwnPlace[], categories: Category[]) => ({
  id: item.id,
  name: itemName(item),
  how_it_is: describeItem(item).label,
  where: item.in_own_place
    ? // In a shared space of someone else, only its name is known here.
      placeLine(places, item.location?.id ?? null) || (item.location?.name ?? 'In no place yet')
    : placeName(item),
  at_home: item.in_own_place || undefined,
  belongs_to_the_team: item.shared || undefined,
  on_the_pickup_list: item.to_storage_at !== null || undefined,
  category: categoryName(categories, item.category, item.kind),
  size: item.size_category ?? undefined,
  price: item.list_price === null ? undefined : formatCents(item.list_price),
  estimated_value: item.estimated_value === null ? undefined : formatCents(item.estimated_value),
  replacement_cost: item.replacement_cost === null ? undefined : formatCents(item.replacement_cost),
  tags: item.tags.length > 0 ? item.tags : undefined,
  in_the_shop_from_home:
    item.home_listing && !item.home_listing.blocked_reason
      ? `${formatCents(item.home_listing.price_cents)}, ${shippingText(item.home_listing.shipping_cents)}`
      : undefined,
  sold_in_the_shop: soldInShop(item),
  posted_by_them_on: item.posts.length > 0 ? item.posts.map(marketName) : undefined,
});

/**
 * With `also`, what belongs to others too: `places` for all that is in the places of this owner, `team`
 * for what the team owns and all that is in its shared spaces.
 */
const load = async (me: Asker, owner: string, also?: 'places' | 'team') =>
  Promise.all([
    also === 'places'
      ? listItemsAtHome(me.db, owner)
      : also === 'team'
        ? listStuff(me.db, { ownerId: owner, team: '', shared: true }).then((s) => s.items)
        : listMyItems(me.db, owner),
    listCategories(me.db),
    // The list works without them.
    listOwnPlaces(me.db, owner).catch(() => []),
  ]);

/** The small copy of its main photo, for the AI to look at. */
async function picture(me: Asker, item: MyItem): Promise<Buffer | null> {
  const path = listPhoto(item);
  if (!path) return null;
  const url = (await photoUrls(me.db, [path], 60))[path];
  const file = url ? await fetch(url).catch(() => null) : null;
  if (!file?.ok) return null;
  const jpeg = Buffer.from(await file.arrayBuffer());
  return jpeg.length <= 1_500_000 ? jpeg : null;
}

export function thingTools(server: McpServer, me: Asker) {
  addTool(server, me, 'find_things', {
    title: 'Find things',
    description:
      'Searches and lists the things the person owns: what STOR.IST stores for them and what they listed at home. Without a query it lists everything. Start here to get the id of a thing.',
    kind: 'look',
    input: {
      query: z.string().max(200).optional().describe('Words such as "blue tent" or "bin 14"'),
      how_it_is: z
        .enum(STUFF_GROUPS.map((g) => g.key))
        .optional()
        .describe(
          'stored: STOR.IST keeps it and it is not for sale or coming home. Never what is at home. other: on its way to us.',
        ),
      where: z
        .enum(['with_us', 'bin', 'shelf', 'spot', 'own', 'not_here'])
        .optional()
        .describe(
          'shelf: in a locker. with_us: everything in storage with STOR.IST now, also what is for sale; use it for "what do I have in storage?". own: in a place at home. not_here: on its way to us.',
        ),
      category: z.string().optional().describe('The slug of a category, from list_categories'),
      size: size.optional(),
      tag: z.enum(THING_TAGS).optional().describe('What the person means to do with it'),
      worth_a_look: z
        .enum(['details', 'long_stored', 'posted', 'still_posted'])
        .optional()
        .describe(
          'details: something about it is missing. long_stored: with STOR.IST for over 6 months. posted: they posted it for sale on another site themselves. still_posted: sold by them, and still to take down elsewhere.',
        ),
      place_id: z
        .uuid()
        .optional()
        .describe(
          'Only what is straight in this place at home, also what belongs to someone else on the team',
        ),
      all_in_team_spaces: z
        .boolean()
        .optional()
        .describe(
          'Everything the team owns or has in its shared spaces, also what belongs to one person. With `of` for a team someone else started. Use it for "what is in our house?"',
        ),
      sort: z.enum(STUFF_SORTS.map((s) => s.key)).optional(),
      page: z.number().int().min(1).default(1),
      ...OF,
    },
    run: async (_, a) => {
      const holder = a.place_id && (await whosePlace(me.db, a.place_id))?.owner_id;
      const [items, categories, places] = await load(
        me,
        holder || (await ownerOf(me, a.of)),
        holder ? 'places' : a.all_in_team_spaces ? 'team' : undefined,
      );
      // Things at home have the status "stored" too, and an AI would say that we have them.
      const notHome =
        a.where === 'with_us' || a.how_it_is === 'stored' || a.worth_a_look === 'long_stored';
      const kept = items
        .filter((i) => i.status !== 'returned')
        .filter((i) => !notHome || !i.in_own_place)
        .filter((i) => a.where !== 'with_us' || HERE.includes(i.status))
        .filter((i) => !a.place_id || i.location?.id === a.place_id)
        .map((item) => ({ ...factsOf(item), item, find: searchable(wordsOf(item, categories)) }));
      const fitting = filterStuff(kept, {
        ...ALL_STUFF,
        group: a.how_it_is ?? 'all',
        places: a.where && a.where !== 'with_us' ? [a.where] : [],
        kinds: a.category === undefined ? [] : [a.category],
        sizes: a.size ? [a.size] : [],
        tags: a.tag ? [a.tag] : [],
        needs: a.worth_a_look ? [a.worth_a_look] : [],
      });
      const { found, close } = a.query
        ? findThings(a.query, fitting, await listSameWords(me.db))
        : { found: fitting, close: false };
      const sorted = sortStuff(found, a.sort ?? 'newest');
      const worth = totalWorth(found);
      const { replacement } = valuesOf(found.map((t) => t.item));
      const [from, to] = [(a.page - 1) * 50, a.page * 50];
      const shown = sorted.slice(from, to);
      const owners =
        holder || a.all_in_team_spaces
          ? await whoseThings(
              me.db,
              shown.map((t) => t.id),
            )
          : {};
      return {
        total: found.length,
        worth_together: worth.priced ? formatCents(worth.cents) : undefined,
        replacement_cost_together: replacement.priced ? formatCents(replacement.cents) : undefined,
        inventory_for_insurance_at: page('/insurance'),
        spelled_differently: close || undefined,
        next_page: to < found.length ? a.page + 1 : undefined,
        things: shown.map((t) => ({
          ...inList(t.item, places, categories),
          belongs_to: t.id in owners ? (owners[t.id]!.whose ?? 'the person') : undefined,
        })),
      };
    },
  });

  addTool(server, me, 'get_thing', {
    title: 'Look at a thing',
    description: 'Everything about one thing, with its main photo.',
    kind: 'look',
    input: { id },
    run: async (_, a) => {
      const item = await getMyItem(me.db, a.id);
      const photos = galleryPhotos(item);
      const [categories, places, urls, bookings, site, jpeg, belongs] = await Promise.all([
        listCategories(me.db),
        listOwnPlaces(me.db, item.location?.owner_id ?? item.owner_id).catch(() => []),
        photoUrls(
          me.db,
          photos.map((p) => p.storage_path),
        ).catch((): Record<string, string> => ({})),
        getMyBookings(me.db),
        getItemSite(me.db, a.id).catch(() => null),
        picture(me, item).catch(() => null),
        whoseThing(me.db, a.id),
      ]);
      const booking = bookings.find((b) => b.items.some((i) => i.item_id === a.id));
      return new WithImage(
        {
          ...inList(item, places, categories),
          belongs_to: belongs?.whose ?? 'this person',
          can_change_it: belongs?.can_change,
          can_be_given_to: belongs?.goes_to.map((g) => ({
            owner_id: g.owner_id,
            the_team: g.shared,
            name: g.whose ?? 'this person',
            not_yet: giveBlocked(g),
          })),
          detail: describeItem(item).meta,
          place_id: item.location?.id,
          notes: item.description,
          category_slug: item.category,
          kind_slug: item.kind,
          brand: item.brand,
          model: item.model,
          color: item.color,
          condition: item.condition,
          condition_note: item.condition_note,
          lowest_price: item.floor_price === null ? undefined : formatCents(item.floor_price),
          replacement_cost:
            item.replacement_cost === null ? undefined : formatCents(item.replacement_cost),
          serial_number: item.insurance?.serial_number ?? undefined,
          bought: item.insurance?.bought_on ?? undefined,
          receipts: item.receipts.length || undefined,
          checked_for_the_shop: item.listed_at !== null,
          kept_at: site && { name: site.name, address: site.address, city: site.city },
          collection: booking && {
            booking_id: booking.id,
            when: windowLabel(booking.window, site?.timezone ?? OFFICE_TZ),
          },
          photos: photos.map((p) => ({ id: p.id, main: p.is_main, link: urls[p.storage_path] })),
          page: page(`/stuff/${a.id}`),
        },
        jpeg,
      );
    },
  });

  addTool(server, me, 'edit_thing', {
    title: 'Change the details of a thing',
    description:
      'Changes the name, notes, category, brand, model, color, condition, price, replacement cost, serial number or purchase date that is noted for a thing. Send only what changes; an empty text clears it. Once we have checked a thing for the shop, only its name, notes, replacement cost, serial number and purchase date can change. This does not put it up for sale.',
    kind: 'change',
    input: {
      id,
      name: z.string().optional(),
      notes: z.string().optional(),
      category: z.string().nullable().optional().describe('A category slug from list_categories'),
      kind: z.string().nullable().optional().describe('A kind slug within that category'),
      brand: z.string().optional(),
      model: z.string().optional(),
      color: z.string().optional(),
      condition: itemConditionSchema.nullable().optional(),
      condition_note: z.string().optional().describe('Marks, faults and missing parts'),
      asking_price: dollars.optional().describe('In dollars'),
      lowest_price: dollars.optional().describe('In dollars'),
      replacement_cost: dollars
        .nullable()
        .optional()
        .describe('What it would cost to buy again, new, in dollars'),
      serial_number: z.string().max(80).optional(),
      bought: boughtSchema
        .nullable()
        .optional()
        .describe('When they bought it, as precise as they know: 2021, 2021-06 or 2021-06-14'),
    },
    run: async (_, a) => {
      const was = await getMyItem(me.db, a.id);
      const category = a.category === undefined ? was.category : a.category || null;
      const sameCategory = category === was.category;
      await saveThingDetails(
        me.db,
        thingDetailsSchema.parse({
          id: a.id,
          title: a.name ?? was.title ?? '',
          description: a.notes ?? was.description ?? '',
          category,
          // A kind belongs to one category.
          kind: a.kind === undefined ? (sameCategory ? was.kind : null) : a.kind || null,
          brand: a.brand ?? was.brand ?? '',
          model: a.model ?? was.model ?? '',
          color: a.color ?? was.color ?? '',
          condition: a.condition === undefined ? was.condition : a.condition,
          conditionNote: a.condition_note ?? was.condition_note ?? '',
          askingPrice: a.asking_price === undefined ? undefined : toCents(a.asking_price),
          lowestPrice: a.lowest_price === undefined ? undefined : toCents(a.lowest_price),
          replacementCost:
            a.replacement_cost == null ? a.replacement_cost : toCents(a.replacement_cost),
          serialNumber: a.serial_number,
          bought: a.bought,
        }),
      );
      const [now, categories] = await Promise.all([getMyItem(me.db, a.id), listCategories(me.db)]);
      const onlyNameAndNotes =
        was.listed_at !== null &&
        Object.keys(a).some(
          (k) =>
            ![
              'id',
              'newId',
              'name',
              'notes',
              'replacement_cost',
              'serial_number',
              'bought',
            ].includes(k),
        );
      return {
        done: true,
        note: onlyNameAndNotes
          ? 'We have checked this one for the shop, so only its name, notes, replacement cost, serial number and purchase date were changed.'
          : undefined,
        thing: inList(now, [], categories),
      };
    },
  });

  addTool(server, me, 'tag_things', {
    title: 'Tag things',
    description:
      'Notes what the person means to do with one or more things, so that they can find them again by it. Only a note: it does not sell, move or throw out anything. A thing can have more than one.',
    kind: 'change',
    input: {
      ids: z.array(z.uuid()).min(1).max(1000).describe('From find_things'),
      add: z.array(z.enum(THING_TAGS)).optional(),
      remove: z.array(z.enum(THING_TAGS)).optional(),
    },
    run: async (_, a) => {
      await tagThings(me.db, a.ids, a);
      return 'Done.';
    },
  });

  const givingTo = async (a: { id: string; owner_id: string; the_team: boolean }) =>
    (await whoseThing(me.db, a.id))?.goes_to.find(
      (g) => g.owner_id === a.owner_id && g.shared === a.the_team,
    );
  addTool(server, me, 'change_owner', {
    title: 'Change whose a thing is',
    description:
      'Gives a thing of this person to the team, or a thing of the team to one person. It stays where it is. Take owner_id and the_team from can_be_given_to in get_thing.',
    kind: 'change',
    input: {
      id,
      owner_id: z.uuid(),
      the_team: z.boolean().describe('true: to the team. false: to one person'),
    },
    ask: async (_, a) => {
      const [item, to] = await Promise.all([getMyItem(me.db, a.id), givingTo(a)]);
      if (!to) throw new Error('It cannot go to them. See can_be_given_to in get_thing.');
      const blocked = giveBlocked(to);
      if (blocked) throw new Error(blocked);
      return `${to.whose === null ? `Make ${itemName(item)} their own` : `Give ${itemName(item)} to ${to.whose}`}. ${giveDetail(to, me.userId)}`;
    },
    run: async (_, a) => {
      await giveThing(me.db, a.id, { owner_id: a.owner_id, shared: a.the_team });
      return 'Done.';
    },
  });

  addTool(server, me, 'set_main_photo', {
    title: 'Choose the main photo of a thing',
    description: 'Picks which of its photos stands for a thing in lists.',
    kind: 'change',
    input: { id, photo_id: z.uuid().describe('From get_thing') },
    run: async (_, a) => {
      await setMyMainPhoto(me.db, a.id, a.photo_id);
      return 'Done.';
    },
  });

  addTool(server, me, 'suggest_details', {
    title: 'Suggest details from the photos',
    description:
      'Asks STOR.IST to read the photos of a thing and suggest a name, description, category, condition, price and replacement cost. Changes nothing: save what the person likes with edit_thing. There is a daily limit.',
    kind: 'look',
    input: { id },
    run: async (_, a) => {
      const { price, replacement, ...rest } = await suggestDetails(me.db, a.id);
      return {
        ...rest,
        price: price && { low: formatCents(price.low), ask: formatCents(price.ask) },
        replacement_cost: replacement === null ? undefined : formatCents(replacement),
      };
    },
  });

  addTool(server, me, 'list_categories', {
    title: 'List categories',
    description:
      'The categories things are sorted in, and the kinds within each, with their slugs.',
    kind: 'look',
    input: {},
    run: () => listCategories(me.db),
  });

  addTool(server, me, 'sort_things', {
    title: 'Sort things into categories',
    description:
      'STOR.IST sorts things into categories by itself. status: how that is going, and what it was unsure about (file those with edit_thing). start: sort everything without a category. keep: the last sorting is good. undo: take the last sorting back.',
    kind: 'change',
    input: { action: z.enum(['status', 'start', 'keep', 'undo']), ...OF },
    run: async (_, a) => {
      const owner = await ownerOf(me, a.of);
      if (a.action === 'start')
        return { done: true, things_in_line: await sortMyThings(me.db, owner) };
      const sorting = await getSorting(me.db, owner);
      if (a.action !== 'status') {
        if (!sorting.sort_id) throw new Error('There is no sorting to keep or take back.');
        await closeSort(me.db, sorting.sort_id, a.action === 'undo');
        return a.action === 'undo' ? 'Taken back.' : 'Kept.';
      }
      const news = sortNews(sorting, await listMyItems(me.db, owner));
      return {
        still_sorting: news.waiting,
        sorted_last: news.sorted.length,
        unsure: news.toCheck.map((i) => ({
          id: i.id,
          name: itemName(i),
          guesses: i.sort_guesses,
        })),
      };
    },
  });

  addTool(server, me, 'sell_thing', {
    title: 'Put a thing up for sale',
    description:
      'Puts a stored thing in the STOR.IST shop, or changes the price of one that is for sale. Only for things STOR.IST stores, not things at home: for those, use sell_from_home.',
    kind: 'change',
    input: {
      id,
      price: dollars.describe('The asking price, in dollars'),
      lowest_price: dollars.describe('The least they accept, in dollars. Buyers never see it.'),
    },
    ask: async (_, a) => {
      const [item, rules] = await Promise.all([getMyItem(me.db, a.id), getSaleRules(me.db)]);
      const price = toCents(a.price);
      const keep = (cents: number) => formatCents(sellerShare(cents, rules.commissionBps));
      return `${item.status === 'for_sale' ? 'Change the price of' : 'Put up for sale:'} ${itemName(item)}, for ${formatCents(price)}, or at least ${formatCents(toCents(a.lowest_price))}. After our ${rules.commissionBps / 100}% fee they keep ${keep(price)}, or at least ${keep(toCents(a.lowest_price))}. Once someone buys it, it is sold.`;
    },
    run: async (_, a) => {
      await sellItem(me.db, a.id, {
        listPrice: toCents(a.price),
        floorPrice: toCents(a.lowest_price),
      });
      return 'Done. Staff check a new thing before it shows in the shop.';
    },
  });

  addTool(server, me, 'sell_from_home', {
    title: 'Sell a thing at home in the shop',
    description:
      'Puts a thing at home in the STOR.IST shop, or changes it there. The person packs it and sends it to the buyer themselves. It needs a photo. Everyone can read the title and description, so leave out private notes. To sell it on another site instead, see get_words_to_post.',
    kind: 'change',
    input: {
      id,
      title: z.string().trim().min(1).max(120).describe('What it is, for buyers'),
      description: z.string().trim().max(4000).describe('What buyers should know, faults too'),
      category: z.string().max(40).describe('A category slug'),
      condition: itemConditionSchema,
      price: dollars.describe('In dollars'),
      shipping: dollars.describe(
        'What the buyer pays for shipping anywhere in Canada, in dollars. 0 when it is free. Ask the person.',
      ),
    },
    ask: async (_, a) => {
      const rules = await getHomeSaleRules(me.db);
      const [price, shipping] = [toCents(a.price), toCents(a.shipping)];
      return `Put ${a.title} in the shop for ${formatCents(price)}, ${shippingText(shipping)}. After our ${rules.feeBps / 100}% fee they get ${formatCents(homeSellerGets(price, shipping, rules.feeBps))}. All its photos show too. When someone buys it, they pack it and send it within ${rules.shipDays} days.`;
    },
    run: async (_, a) => {
      await listOwnThing(me.db, a.id, {
        ...a,
        price: toCents(a.price),
        shipping: toCents(a.shipping),
      });
      return { done: true, page: page(`/items/${a.id}`) };
    },
  });

  addTool(server, me, 'take_out_of_shop', {
    title: 'Take a thing at home out of the shop',
    description: 'For a thing put there with sell_from_home. It stays where it is.',
    kind: 'change',
    input: { id },
    run: async (_, a) => {
      await unlistOwnThing(me.db, a.id);
      return 'It is out of the shop.';
    },
  });

  addTool(server, me, 'note_sent_to_buyer', {
    title: 'Note that a sold thing is on its way',
    description:
      'For a thing at home that sold in the STOR.IST shop: the person has sent it to the buyer. We tell the buyer. Again to correct the tracking number.',
    kind: 'change',
    input: {
      id,
      carrier: z.string().trim().max(60).default('').describe('Such as Canada Post'),
      tracking: z.string().trim().max(100).default('').describe('The tracking number'),
    },
    ask: (_, a) =>
      Promise.resolve(
        `Tell the buyer that it is on its way${a.carrier ? ` with ${a.carrier}` : ''}${a.tracking ? `, tracking number ${a.tracking}` : ''}. Only when it really is: the sale cannot be cancelled after that.`,
      ),
    run: async (_, a) => {
      const sale = homeSaleOf(await getMyItem(me.db, a.id));
      if (!sale) throw new Error('It did not sell in our shop.');
      await sendOwnThing(me.db, sale.order_id, a);
      return 'Noted. We told the buyer.';
    },
  });

  addTool(server, me, 'cancel_sale_from_home', {
    title: 'Cancel a sale and pay the buyer back',
    description:
      'For a thing at home that sold in the STOR.IST shop and that the person cannot send, or that the buyer says is wrong. The buyer gets everything back and reads the reason.',
    kind: 'change',
    input: { id, reason: z.string().trim().min(1).max(300) },
    ask: async (_, a) => {
      const sale = homeSaleOf(await getMyItem(me.db, a.id));
      if (!sale) throw new Error('It did not sell in our shop.');
      return `Cancel the sale of ${sale.title} and give the buyer ${formatCents(sale.price_cents + sale.shipping_cents)} back. The buyer reads: "${a.reason}". This cannot be undone.`;
    },
    run: async (_, a) => {
      const sale = homeSaleOf(await getMyItem(me.db, a.id));
      if (!sale) throw new Error('It did not sell in our shop.');
      await cancelOwnThingSale(me.db, sale.order_id, a.reason);
      return 'Cancelled. The buyer is getting their money back.';
    },
  });

  const site = z
    .string()
    .describe('The slug of a site from get_words_to_post. "other" for any other site.');
  const site_name = z.string().max(40).optional().describe('The name of the site, for "other"');

  addTool(server, me, 'get_words_to_post', {
    title: 'Get the words to sell a thing on other sites',
    description:
      'For a thing at home that the person sells themselves on Facebook Marketplace, Kijiji, eBay, Poshmark, Depop or elsewhere, with their own account: a title, description and price that fit each site, and the page to post it on. The person posts it. STOR.IST does not, and takes no fee. Let them read the words first, because their own notes are in them.',
    kind: 'look',
    input: { id },
    run: async (_, a) => {
      const [item, sites] = await Promise.all([getMyItem(me.db, a.id), listMarketplaces(me.db)]);
      const price = priceToPost(item);
      return {
        price: price === null ? undefined : formatCents(price),
        price_is_our_estimate: (price !== null && item.list_price === null) || undefined,
        posted_on: item.posts.map(marketName),
        sites: sites.map((s) => ({
          site: s.slug,
          name: s.name,
          post_it_at: s.post_url ?? undefined,
          most_photos: s.photos_max ?? undefined,
          tip: s.tip ?? undefined,
          ...wordsToPost(item, s),
        })),
      };
    },
  });

  // On eBay from here: only what is needed to say whether that can be done, and what to do if not.
  const onEbay = async (itemId: string) => {
    const [own, listing] = await Promise.all([getOwnEbay(me.db), getOwnEbayListing(me.db, itemId)]);
    if (!own.possible && !listing) return undefined;
    return {
      on_ebay_now: listing
        ? {
            terms: ebayTerms(listing),
            page: ebayPage(listing),
            problem: listing.error ?? undefined,
          }
        : undefined,
      account_connected: !!own.account && !own.account.must_reconnect,
      postal_code: own.account?.postal_code ?? undefined,
      to_connect:
        own.account && !own.account.must_reconnect
          ? undefined
          : `The person does that themselves, on the page of the thing: ${page(`/stuff/${itemId}`)}, under "Sell it yourself", eBay. It is part of the Unlimited plan.`,
    };
  };

  addTool(server, me, 'get_ebay_choices', {
    title: 'See what eBay asks about a thing',
    description:
      "For put_on_ebay: whether the person's own eBay account is connected, eBay's categories that fit the thing, the best first, and what eBay asks in one of them, with our guesses. Without category_id it is the best one.",
    kind: 'look',
    input: {
      id,
      search: z
        .string()
        .min(1)
        .max(200)
        .describe('What it is, in a few words, such as "ski boots"'),
      category_id: z.string().max(20).optional(),
    },
    run: async (_, a) => {
      const ebay = await onEbay(a.id);
      if (!ebay) return 'eBay cannot be connected yet. Use get_words_to_post.';
      if (!ebay.account_connected) return ebay;
      const categories = await ebayCategories(me.db, a.id, a.search);
      const category = a.category_id ?? categories[0]?.id;
      return {
        ...ebay,
        categories,
        category_id: category,
        questions: category ? await ebayQuestions(me.db, a.id, category) : [],
      };
    },
  });

  addTool(server, me, 'put_on_ebay', {
    title: 'Put a thing up for sale on their own eBay',
    description:
      'Puts a thing at home up for sale on the eBay account that the person connected, with its photos, or changes what is there. Buyers can buy it straight away. Take the words from get_words_to_post, and the category and answers from get_ebay_choices. Leave out mail_price if they do not mail it.',
    kind: 'change',
    input: {
      id,
      title: z.string().trim().min(1).max(80),
      description: z.string().trim().min(1).max(3500),
      price: dollars.describe('The price, in dollars'),
      mail_price: z
        .number()
        .min(0)
        .max(1000)
        .optional()
        .describe('What the buyer pays for mailing within Canada, in dollars. 0: free'),
      pickup: z.boolean().describe('The buyer may come and get it'),
      postal_code: z.string().max(20).describe('Where it is. Ask, if get_ebay_choices has none.'),
      category_id: z.string().max(20),
      answers: z
        .record(z.string(), z.string().max(200))
        .describe('The answer to each question of get_ebay_choices, by its name'),
    },
    ask: async (_, a) => {
      const [item, own] = await Promise.all([getMyItem(me.db, a.id), getOwnEbay(me.db)]);
      if (!own.account)
        throw new Error('Their eBay account is not connected. See get_ebay_choices.');
      const terms = ebayTerms({
        price_cents: toCents(a.price),
        mail_cents: a.mail_price === undefined ? null : toCents(a.mail_price),
        pickup: a.pickup,
      });
      return `Put ${itemName(item)} up for sale on eBay, as ${own.account.username}: "${a.title}", ${terms}. Description: "${a.description}". Buyers can buy it straight away, there are no returns, and eBay takes a fee when it sells.`;
    },
    run: async (_, a) => {
      const listing = await listOnOwnEbay(me.db, a.id, {
        title: a.title,
        description: a.description,
        price: toCents(a.price),
        mail: a.mail_price === undefined ? null : toCents(a.mail_price),
        pickup: a.pickup,
        postalCode: a.postal_code,
        categoryId: a.category_id,
        answers: a.answers,
      });
      return `It is on eBay: ${ebayPage({ listing_id: listing })}. STOR.IST tells them when it sells.`;
    },
  });

  addTool(server, me, 'take_off_ebay', {
    title: 'Take a thing off their eBay',
    description:
      'Ends the sale on eBay of a thing that was put there from STOR.IST. One that they posted there themselves: they delete it on eBay, and note_own_sale keeps track.',
    kind: 'change',
    input: { id },
    run: async (_, a) => {
      await takeOffOwnEbay(me.db, a.id);
      return 'Done. It is off eBay.';
    },
  });

  addTool(server, me, 'note_own_sale', {
    title: 'Note where a thing is posted, or that it sold',
    description:
      'Keeps track of a thing at home that the person sells themselves on another site. Only a note: it changes nothing on that site. posted: they posted it there. taken_down: it is not there any more. sold: it sold, so it leaves its place; price and site may be left out. not_sold_after_all: puts a sold thing back.',
    kind: 'change',
    input: {
      id,
      what: z.enum(['posted', 'taken_down', 'sold', 'not_sold_after_all']),
      site: site.optional(),
      site_name,
      price: dollars.optional().describe('What it sold for, in dollars'),
    },
    run: async (_, a) => {
      if (a.what === 'not_sold_after_all') {
        await undoOwnSale(me.db, a.id);
        return 'It is back on their list, where it was.';
      }
      const at = a.site ? { marketplace: a.site, siteName: a.site_name } : null;
      if (a.what === 'sold') {
        await sellOwnThing(me.db, a.id, {
          price: a.price === undefined ? null : toCents(a.price),
          site: at,
        });
        const { posts } = await getMyItem(me.db, a.id);
        return { done: true, still_to_take_down_on: posts.map(marketName) };
      }
      if (!at) throw new Error('Say on which site.');
      if (a.what === 'posted') {
        await postOwnThing(me.db, a.id, at);
        return 'Noted.';
      }
      const { posts } = await getMyItem(me.db, a.id);
      const post = posts.find(
        (p) =>
          p.marketplace === at.marketplace &&
          (p.site_name ?? '').toLowerCase() === (at.siteName ?? '').toLowerCase(),
      );
      if (!post) throw new Error('It is not noted as posted there.');
      await unpostOwnThing(me.db, post.id);
      return 'Noted.';
    },
  });

  addTool(server, me, 'stop_selling', {
    title: 'Take a thing off sale',
    description: 'Takes a thing out of the shop. It stays stored.',
    kind: 'change',
    input: { id },
    run: async (_, a) => {
      await withdrawItem(me.db, a.id);
      return 'It is off sale and stays stored.';
    },
  });

  addTool(server, me, 'list_collection_times', {
    title: 'List times to collect a thing',
    description:
      'When the person can come to collect a stored thing, and which other things are waiting to be collected.',
    kind: 'look',
    input: { id, ...OF },
    run: async (_, a) => {
      const [slots, site, waiting, sites, bookings] = await Promise.all([
        getCollectionSlots(me.db, a.id),
        getItemSite(me.db, a.id),
        getThingsToRetrieve(me.db, a.of),
        listSites(me.db),
        getMyBookings(me.db),
      ]);
      const zone = (siteId: string) => sites.find((s) => s.id === siteId)?.timezone ?? OFFICE_TZ;
      return {
        at: site,
        times: slots.map((s) => ({
          time_id: s.id,
          when: windowLabel(s, site?.timezone ?? OFFICE_TZ),
          spots_left: s.spots_left,
        })),
        things_without_a_time: waiting.map((w) => w.item_id),
        booked: bookings.map((b) => ({
          booking_id: b.id,
          when: windowLabel(b.window, zone(b.window.site_id)),
          things: b.items.map((i) => i.item_id),
        })),
      };
    },
  });

  addTool(server, me, 'bring_things_home', {
    title: 'Collect stored things',
    description:
      'The person collects stored things from us, which is free. With time_id it books that time for all of them. Without one we get them ready, and they pick a time later. To have whole bins brought to their door instead, use book_delivery.',
    kind: 'change',
    input: {
      ids: z.array(z.uuid()).min(1).max(100),
      time_id: z.uuid().optional().describe('From list_collection_times'),
    },
    run: async (_, a) => {
      if (a.time_id) {
        await bookCollection(me.db, { bookingId: a.newId, windowId: a.time_id, itemIds: a.ids });
        return { done: true, booking_id: a.newId };
      }
      for (const [n, thing] of a.ids.entries()) {
        try {
          await bringHome(me.db, thing);
        } catch (e) {
          if (n === 0) throw e;
          const why = e instanceof Error ? e.message : 'It did not work.';
          throw new Error(
            `The first ${n} are coming home. The next one, ${thing}, is not: ${why}`,
            {
              cause: e,
            },
          );
        }
      }
      return 'We are getting them ready.';
    },
  });

  addTool(server, me, 'change_collection', {
    title: 'Move or cancel a collection time',
    description:
      'Moves a booked collection to another time, or cancels it. After cancelling, the things still wait for a time: use keep_stored to leave them with us.',
    kind: 'change',
    input: {
      booking_id: z.uuid(),
      new_time_id: z.uuid().optional().describe('Leave out to cancel'),
    },
    run: async (_, a) => {
      if (a.new_time_id) await moveCollection(me.db, a.booking_id, a.new_time_id);
      else await cancelCollection(me.db, a.booking_id);
      return a.new_time_id ? 'The time is changed.' : 'Cancelled.';
    },
  });

  addTool(server, me, 'keep_stored', {
    title: 'Keep a thing stored after all',
    description:
      'For something that was coming home: it stays with us, and loses its collection time.',
    kind: 'change',
    input: { id },
    run: async (_, a) => {
      await keepStored(me.db, a.id);
      return 'It stays stored.';
    },
  });
}
