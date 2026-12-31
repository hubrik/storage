// Becoming a host: words and rules for the application, shared by the app, the website and the
// back office. The database decides; this only says it.
import { formatCents, type Cents } from './money';
import { choicesByName, type OwnPlace } from './own-places';

export const HOST_CHECKS = [
  'identity',
  'criminal_record',
  'right_to_use',
  'zoning',
  'insurance',
  'visit',
  'training',
  'key_holders',
] as const;
export type HostCheckKind = (typeof HOST_CHECKS)[number];

/** What can be missing: a check, a bank account, or the place itself. */
export const HOST_NEEDS = [...HOST_CHECKS, 'bank', 'place'] as const;
export type HostNeed = (typeof HOST_NEEDS)[number];

export const HOST_STATES = [
  'waiting',
  'refused',
  'withdrawn',
  'paused_by_us',
  'stopped',
  'paused',
  'ready',
] as const;
export type HostState = (typeof HOST_STATES)[number];

export const RIGHTS_TO_USE = ['own', 'rent', 'strata'] as const;
export type RightToUse = (typeof RIGHTS_TO_USE)[number];
export const RIGHT_TO_USE: Record<RightToUse, string> = {
  own: 'I own it',
  rent: 'I rent it',
  strata: 'It is in a strata',
};

/** Each with what the host has to do for it. */
export const HOST_NEED: Record<HostNeed, { name: string; how: string }> = {
  identity: {
    name: 'Who you are',
    how: 'Show us photo ID with the name on your bank account.',
  },
  criminal_record: {
    name: 'Criminal record check',
    how: 'We ask you to have one done, and see only the result.',
  },
  right_to_use: {
    name: 'You may use the space for this',
    how: 'Show that you own it, or a letter from your landlord or strata that says yes.',
  },
  zoning: {
    name: 'Business licence and zoning',
    how: 'Show that your city allows it at this address.',
  },
  insurance: {
    name: 'Insurance',
    how: 'Show that your insurer knows about it and covers it.',
  },
  visit: { name: 'Our visit', how: 'We come and look at the space with you.' },
  training: {
    name: 'Training',
    how: 'A short training, and taking things in once with us beside you.',
  },
  key_holders: {
    name: 'Others with a key',
    how: 'The same ID and criminal record check for everyone who has a key.',
  },
  bank: { name: 'Bank account', how: 'Where we pay you. You add it on the Money page.' },
  place: {
    name: 'The space itself',
    how: 'The space you offered was removed or changed. Ask us to change it.',
  },
};

/** The checks that need a last day when they pass. The database has the same rule. */
export const CHECK_ENDS: readonly HostCheckKind[] = ['criminal_record', 'zoning', 'insurance'];

/** For the host. */
export const HOST_STATE: Record<HostState, { title: string; words: string }> = {
  waiting: {
    title: 'We are checking your application',
    words: 'We email you about each check. A person decides, not a computer.',
  },
  refused: {
    title: 'We said no for now',
    words: 'You can ask us to look again, when something changed or you think we are wrong.',
  },
  withdrawn: { title: 'Withdrawn', words: 'You took your application back.' },
  paused_by_us: {
    title: 'We paused your hosting',
    words: 'You cannot take in anything new for now.',
  },
  stopped: {
    title: 'Your hosting is stopped',
    words: 'You cannot take in anything new until everything below is in order.',
  },
  paused: { title: 'You are taking a break', words: 'Nobody can book your space now.' },
  ready: {
    title: 'You are approved',
    words: 'Everything is checked. We tell you when the first people can book.',
  },
};

/** The same for the team, in a list. */
export const HOST_STATE_SHORT: Record<HostState, string> = {
  waiting: 'To decide',
  refused: 'Refused',
  withdrawn: 'Withdrawn',
  paused_by_us: 'Paused by us',
  stopped: 'Stopped: something is missing',
  paused: 'Paused by the host',
  ready: 'Approved',
};

export type HostPrices = {
  bin_price_cents: Cents;
  large_price_cents: Cents;
  bin_intake_cents: Cents;
  thing_intake_cents: Cents;
};

/** Lowest and highest are the same in the database. */
export const HOST_PRICE: Record<keyof HostPrices, { label: string; words: string; min: Cents }> = {
  bin_price_cents: { label: 'A bin, each month', words: 'a month for a bin', min: 100 },
  large_price_cents: {
    label: 'A large thing, each month',
    words: 'a month for a large thing',
    min: 100,
  },
  bin_intake_cents: {
    label: 'Taking in a packed bin, once',
    words: 'once to take in a packed bin',
    min: 0,
  },
  thing_intake_cents: {
    label: 'Taking in another thing, once',
    words: 'once to take in another thing',
    min: 0,
  },
};
export const HOST_PRICES = Object.keys(HOST_PRICE) as (keyof HostPrices)[];
export const HOST_PRICE_MAX: Cents = 50_000;

/** "$15 a month for a bin" */
export const hostPriceLines = (p: HostPrices): string[] =>
  HOST_PRICES.map((k) => `${formatCents(p[k])} ${HOST_PRICE[k].words}`);

/** The same as below, each under what it is in, to pick one. */
export const choicesToOffer = (places: readonly OwnPlace[]) =>
  choicesByName(places, new Set(placesToOffer(places).map((p) => p.id)));

/** The areas and lockers they can offer. */
export const placesToOffer = (places: readonly OwnPlace[]): OwnPlace[] =>
  places.filter((p) => p.kind === 'locker' || p.kind === 'shelf');
