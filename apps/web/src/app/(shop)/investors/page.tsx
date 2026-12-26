import Link from 'next/link';
import { mainButton } from '@/components/get-app-button';
import cube from '../pictures/cube.webp';
import { Heading, Points, StoryPage, textLink } from '../story-page';
import { NotAnOffer } from './not-an-offer';

export const metadata = {
  title: 'Investors',
  description:
    'The idea behind STOR.IST as a business, what we are testing in Nelson, and the evidence we want before we grow.',
};

const WAYS = [
  [
    'Home',
    'A searchable photo catalogue of what a household owns and where it is, for a monthly subscription. It can reach households across Canada, and we can test demand in a new city before committing to a single pickup route.',
  ],
  [
    'Storage and resale',
    'Pickup, storage by item and return delivery, starting in Nelson. Things move between home and storage without being catalogued again. When a customer sells something, we earn a commission.',
  ],
] as const;

const EVIDENCE = [
  [
    'Households renew Home',
    'People keep paying after the initial burst of organizing wears off, and when they need less storage.',
  ],
  [
    'Local routes cover their direct costs',
    'We’ll count what we spend on acquisition, handling and delivery.',
  ],
  [
    'Useful goods return to use',
    'We’ll report confirmed reuse separately from estimates, and publish our methods.',
  ],
] as const;

const STAGES = [
  'Rik’s own crawl space.',
  'A small group of households in Nelson.',
  'Commercial service with a storage partner.',
];

// Says nothing about an amount, a date or terms: see "About us and investors" in docs/decisions.md.
export default function InvestorsPage() {
  return (
    <StoryPage
      title="When the last bin is empty"
      intro={
        <p>
          Imagine a customer empties her last storage bin. Would she still pay us? We’re building
          STOR.IST around the idea that she would.
        </p>
      }
      picture={cube}
      alt="An open orange cube on a still, dark green lake"
    >
      <p>
        She still wants to know which bin holds the tent poles, and what she can pass along. The
        more useful that record becomes, the more reason she has to keep it. That’s the opportunity
        we see in the circular economy: recurring revenue from helping people get more use out of
        what they already own.
      </p>
      <p>
        <Link href="/founder-letter" className={textLink}>
          Read the founder’s letter
        </Link>
      </p>

      <Heading>Two ways to grow</Heading>
      <Points points={WAYS} />

      <Heading>What we want to prove first</Heading>
      <p>
        Before we grow beyond Nelson, we want evidence of three things. We’ll share the results for
        each, including where the economics and the environmental outcomes pull in different
        directions.
      </p>
      <Points points={EVIDENCE} />

      <Heading>How we’ll get there</Heading>
      <ol className="list-decimal space-y-2 pl-6">
        {STAGES.map((s) => (
          <li key={s} className="pl-1">
            {s}
          </li>
        ))}
      </ol>
      <p>
        See{' '}
        <Link href="/sustainability" className={textLink}>
          how we’ll measure our impact
        </Link>
        .
      </p>

      <Heading>Let’s talk</Heading>
      <p>If the opening question interests you too, Rik would like to hear from you.</p>
      <p>
        <a href="mailto:rik@stor.ist" className={mainButton}>
          Email Rik
        </a>
      </p>
      <NotAnOffer />
    </StoryPage>
  );
}
