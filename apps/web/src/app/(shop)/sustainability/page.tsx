import Link from 'next/link';
import knoll from '../pictures/knoll.webp';
import { Heading, Points, StoryPage, textLink } from '../story-page';

export const metadata = {
  title: 'Our sustainability commitment',
  description:
    'What STOR.IST commits to, how we will measure whether things really get used again, and what we do not know yet.',
};

// Everything here comes from Rik's About text and founder's letter. In Canada a claim about the
// environment needs proof (Competition Act), so add a result only together with how it was measured.
const COMMITMENTS = [
  [
    'Help you use what you have',
    'When you can see what you own and where it is, you can look there first, before you buy.',
  ],
  [
    'Make passing things on as easy as keeping them',
    'When you’re done with something, it should be simple to sell it or find it a good home.',
  ],
  [
    'Do well when you store less',
    'Storage fees give us a reason to keep bins full. Home subscriptions and resale commissions give us a reason to help you empty them. We’re building the business around both.',
  ],
  [
    'Keep your home private',
    'What you own is private by default, and you choose what to share. We’ll report our impact without showing what’s inside anyone’s home.',
  ],
] as const;

const MEASURES = [
  [
    'What would have happened otherwise',
    'Someone who buys used snowshoes might have bought new ones, borrowed a pair or gone without. We’ll ask.',
  ],
  ['Whether things get used', 'We’ll follow up with buyers to find out.'],
  [
    'Facts and estimates, kept apart',
    'We’ll report confirmed reuse separately from estimates of avoided emissions, plastic and disposal.',
  ],
  [
    'Our own footprint',
    'Any climate comparison will count the extra trips and the storage it took.',
  ],
  [
    'What it means for people',
    'We’ll track what buyers pay, what sellers keep after fees and how often local handoffs succeed.',
  ],
  [
    'What didn’t work',
    'We’ll publish our methods, say how many people didn’t answer, and report cases where delivery outweighed the environmental benefit.',
  ],
] as const;

export default function SustainabilityPage() {
  return (
    <StoryPage
      title="Another winter out of what we already own"
      intro={<p>Our sustainability commitment, and how we’ll know if we’re keeping it.</p>}
      picture={knoll}
      alt="Boots, a rope, a camera, letters and other things laid out in calm rows"
    >
      <p>
        We’re building STOR.IST to help people see what they have, put it to use and pass it along
        when they’re done. We think that could mean buying less and throwing less away. We want to
        find out, and to be open about what we learn.
      </p>

      <Heading>What we commit to</Heading>
      <Points points={COMMITMENTS} />

      <Heading>How we’ll measure it</Heading>
      <Points points={MEASURES} />

      <Heading>Where we are today</Heading>
      <p>
        We’re just starting, in Nelson, British Columbia. We don’t have results yet, so we make no
        claims about emissions or waste avoided. When we have results, we’ll share them together
        with the assumptions behind them.
      </p>
      <p>
        <Link href="/about" className={textLink}>
          Read why Rik started STOR.IST
        </Link>
      </p>
    </StoryPage>
  );
}
