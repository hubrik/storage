// Trust between a host and someone who stores: what went wrong, reviews, surprise checks and everything
// out at once, in words. Shared by the apps, the website and the back office.
import { formatCents, type Cents } from './money';

export type HostSide = 'renter' | 'host';

export const HOST_CLAIM_KINDS = ['damaged', 'missing', 'space', 'other'] as const;
export type HostClaimKind = (typeof HOST_CLAIM_KINDS)[number];
export const HOST_CLAIM_KIND: Record<HostClaimKind, string> = {
  damaged: 'Something is damaged',
  missing: 'Something is missing',
  space: 'My space is damaged',
  other: 'Something else',
};
/** Only a host has a space to damage. */
export const claimKindsFor = (you: HostSide): HostClaimKind[] =>
  HOST_CLAIM_KINDS.filter((k) => k !== 'space' || you === 'host');
/** Those have to be about a thing. */
export const claimNeedsThings = (kind: HostClaimKind) => kind === 'damaged' || kind === 'missing';

export const HOST_CLAIM_STATUSES = ['open', 'closed', 'withdrawn'] as const;
export type HostClaimStatus = (typeof HOST_CLAIM_STATUSES)[number];

export const HOST_CLAIM_OUTCOMES = ['renter', 'host', 'agreed', 'none'] as const;
export type HostClaimOutcome = (typeof HOST_CLAIM_OUTCOMES)[number];
/** For the team. */
export const HOST_CLAIM_OUTCOME: Record<HostClaimOutcome, string> = {
  renter: 'The person who stores is right',
  host: 'The host is right',
  agreed: 'They agreed with each other',
  none: 'We cannot say',
};

/** Before they tell us, so that nobody waits for money. */
export const HOST_CLAIM_WORDS =
  'We read both sides and decide with the photos and seals. We write down what you ask for, but nobody is paid or charged through the app for it now.';

/** How it stands, for one of the two. */
export function hostClaimStatus(c: {
  status: HostClaimStatus;
  outcome: HostClaimOutcome | null;
  you: HostSide;
}): string {
  if (c.status === 'open') return 'We are looking at it';
  if (c.status === 'withdrawn') return 'Taken back';
  if (c.outcome === 'agreed') return 'Closed: you agreed with each other';
  if (c.outcome === 'none') return 'Closed: we cannot say what happened';
  return c.outcome === c.you ? 'Closed: we agree with you' : 'Closed: we do not agree with you';
}

/** Who wrote a line under it, for one of the two. */
export const claimWriter = (side: HostSide | 'team', you: HostSide, other: string): string =>
  side === 'team' ? 'STOR.IST' : side === you ? 'You' : other;

/** "4.5 out of 5, from 3 people". Null without any. */
export function ratingLine(r: { stars: number | null; count: number } | null): string | null {
  if (!r || r.count === 0 || r.stars === null) return null;
  return `${r.stars} out of 5 stars, from ${r.count === 1 ? '1 person' : `${r.count} people`}`;
}

export const starWords = (stars: number) => `${stars} ${stars === 1 ? 'star' : 'stars'}`;

export const HOST_REVIEW_WORDS =
  'The other one reads it once you both wrote one, or after 14 days. After that it stays as it is.';

/** For whoever asks what they ask for. */
export const askedLine = (cents: Cents | null): string | null =>
  cents === null ? null : `You ask for ${formatCents(cents)}. Only we see that.`;

export const SPOT_CHECK_STATUSES = ['open', 'answered', 'right', 'wrong', 'off'] as const;
export type SpotCheckStatus = (typeof SPOT_CHECK_STATUSES)[number];
/** For the team. */
export const spotCheckWords = (c: { status: SpotCheckStatus; missed_at: string | null }): string =>
  ({
    open: c.missed_at ? 'Missed, and not done yet' : 'Waiting for the host',
    answered: 'To look at',
    right: 'Right',
    wrong: 'Not right',
    off: 'Called off',
  })[c.status];

/** "All of it has to leave by June 3, 2027." */
export const leavingLine = (by: string): string =>
  `Everything has to leave by ${new Date(`${by}T12:00:00Z`).toLocaleDateString('en-CA', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })}.`;
