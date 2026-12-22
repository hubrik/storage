// What every automated sales channel does. A new channel is a new adapter.
// (Facebook Marketplace has no API for this; its listings are a staff queue in the database.)

/** A thing as the channel sees it. Never the owner, or more of its location than the city. */
export type ChannelItem = {
  itemId: string;
  title: string;
  description: string | null;
  /** Cents, CAD. */
  price: number;
  photoUrls: string[];
  city: string | null;
  /** The channel's key for the site it is at. */
  locationKey: string;
};

/** What the channel calls the listing, as stored on the listings row. */
export type ChannelListing = {
  externalId: string | null;
  offerId: string | null;
  url: string | null;
};

/** A paid order on the channel for one of our things. */
export type ChannelOrder = {
  orderId: string;
  itemId: string;
  /** Cents, CAD. */
  price: number;
  /** Cents the channel kept. */
  fees: number;
  buyerName: string | null;
  buyerEmail: string | null;
};

export interface Channel {
  /** Put the thing up for sale; safe to call again after a partial failure. */
  publish(item: ChannelItem, known: ChannelListing): Promise<ChannelListing>;
  /** Change a live listing (price, title, description, photos). */
  update(item: ChannelItem, listing: ChannelListing): Promise<ChannelListing>;
  /** Take the listing down. Already gone counts as done. */
  end(listing: ChannelListing): Promise<void>;
  /** Paid orders changed since a moment, for the sale path. */
  ordersSince(since: Date): Promise<{ orders: ChannelOrder[]; until: Date }>;
}

/** An error carrying what the channel managed to create before failing, so a retry can reuse it. */
export class ChannelError extends Error {
  constructor(
    message: string,
    readonly partial: Partial<ChannelListing> = {},
  ) {
    super(message);
  }
}
