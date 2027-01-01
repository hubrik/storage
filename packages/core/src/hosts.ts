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
  bank: { name: 'Bank account', how: 'Where we pay you. Stripe keeps it, we do not see it.' },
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
    words: 'Everything is checked. We tell you when someone wants to store with you.',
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

// ---------------------------------------------------------------------------
// The host's work
// ---------------------------------------------------------------------------

/** When people can come. 0 is Sunday; times are "09:00", on the clock at the space. */
export type HostHours = { weekday: number; opens: string; closes: string };

/** The week as people here read it: Monday first. */
export const HOST_WEEK: readonly { weekday: number; name: string }[] = [
  { weekday: 1, name: 'Monday' },
  { weekday: 2, name: 'Tuesday' },
  { weekday: 3, name: 'Wednesday' },
  { weekday: 4, name: 'Thursday' },
  { weekday: 5, name: 'Friday' },
  { weekday: 6, name: 'Saturday' },
  { weekday: 0, name: 'Sunday' },
];

/** "9", "9:30 am", "5pm" or "17:00" as "09:00". Null when it is not a time. */
export function clockTime(typed: string): string | null {
  const m = /^(\d{1,2})(?:[:.](\d{2}))?\s*(?:([ap])\.?m\.?)?$/.exec(typed.trim().toLowerCase());
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2] ?? 0);
  if (minute > 59 || hour > 23 || (m[3] && (hour < 1 || hour > 12))) return null;
  if (m[3]) hour = (hour % 12) + (m[3] === 'p' ? 12 : 0);
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** "09:00" as "9 am", "17:30" as "5:30 pm". */
export function clockWords(time: string): string {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  const minutes = minute ? `:${String(minute).padStart(2, '0')}` : '';
  return `${hour % 12 || 12}${minutes} ${hour < 12 ? 'am' : 'pm'}`;
}

/** "Saturday 9 am to 12 pm", Monday first. */
export const hoursLines = (hours: readonly HostHours[]): string[] =>
  HOST_WEEK.flatMap(({ weekday, name }) =>
    hours
      .filter((h) => h.weekday === weekday)
      .map((h) => `${name} ${clockWords(h.opens)} to ${clockWords(h.closes)}`),
  );

/** Read in the staff app, one page at a time, before the first practice. */
export const HOST_TRAINING: readonly { title: string; points: readonly string[] }[] = [
  {
    title: 'What you may take in',
    points: [
      'Clean, dry things that one or two people can carry.',
      'Never: food, plants or animals, fuel, gas, paint or other chemicals, weapons, drugs, cash or jewellery.',
      'When you are not sure, say no and ask us. You may always say no.',
    ],
  },
  {
    title: 'Look at it together',
    points: [
      'Open each bag and bin while the person is there.',
      'Take a clear photo of each thing. Show scratches and marks.',
      'The photo is what we go by when someone says that something broke.',
    ],
  },
  {
    title: 'A label on everything',
    points: [
      'Each bin gets one of our labels. Everything in it belongs to one person.',
      'Something too big for a bin gets its own label.',
      'Scan the label before you put it away, so that it can always be found.',
    ],
  },
  {
    title: 'Keep it safe',
    points: [
      'Lock the space each time you leave it.',
      'Keep bins off the floor and away from heat and water.',
      'Do not open, use, lend or move out what people store with you.',
      'Only you, and helpers we have checked, go in.',
      'Now and then we ask for a photo of a few closed bins with their seals. You have a day for it.',
    ],
  },
  {
    title: 'When something goes wrong',
    points: [
      'Water, fire, a break-in, damage or something missing: tell us the same day.',
      'In danger, leave and call 911 first.',
      'Do not settle it with the person yourself. We help you both.',
    ],
  },
];
