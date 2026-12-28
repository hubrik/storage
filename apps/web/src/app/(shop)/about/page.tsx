import Link from 'next/link';
import skis from '../pictures/skis-portrait.webp';
import { Heading, Points, StoryPage, textLink } from '../story-page';

export const metadata = {
  title: 'About us',
  description:
    'The mission, vision and values of STOR.IST: a circular economy, built on a better relationship with the stuff we already own.',
};

const VALUES = [
  [
    'Peace',
    'A clear space lets you breathe. What’s there is there on purpose, and you know where to find the rest.',
  ],
  [
    'Care',
    'Keeping means storing. It also means cherishing, preserving and protecting. Each thing matters to someone, and we handle it that way.',
  ],
  [
    'Freedom',
    'You decide what stays and what goes. Keeping things shouldn’t keep you from living, moving or changing your mind.',
  ],
  [
    'Abundance',
    'There’s plenty here already. Sometimes you keep the snowshoes. Sometimes you keep them in use.',
  ],
  [
    'Privacy',
    'A list of what’s in your home is an intimate record. It’s private by default, and you choose what to share.',
  ],
  [
    'Honesty',
    'We say what we know and what we don’t. We’ll share our results, including the ones that didn’t go our way.',
  ],
] as const;

/** What Rik's vision looks like in someone's life. Aims, not results. */
const VISION = [
  ['Insurance gets easier.', 'When someone asks what you own, you already have the list.'],
  [
    'Selling and giving get easier.',
    'When you’re done with something, its next home is close at hand.',
  ],
  [
    'Your stuff gets new jobs.',
    'Hidden in a storage locker or a basement, it can’t do much. Once you can see it, you can use it to design the life you want.',
  ],
] as const;

/** The one sentence a section is about, larger than the text under it. */
function Statement({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-balance font-display text-2xl font-medium leading-snug tracking-[-0.02em]">
      {children}
    </p>
  );
}

export default function AboutPage() {
  return (
    <StoryPage
      title="Keep what matters. Live lightly."
      intro={
        <p>
          The things we keep tell the story of who we are, where we’ve been and who we might become.
        </p>
      }
      picture={skis}
      alt="A pair of old wooden skis leaning against a dark green wall"
    >
      {/* The mission and vision are Rik's. Change them only with Rik. */}
      <Heading>Our mission</Heading>
      <Statement>
        To create a delightful experience for our customers while helping the environment and
        society.
      </Statement>
      <p>
        Open your phone, find the snowshoes and see exactly which bin they’re in. If you’re done
        with them, it should be just as easy to sell them or pass them along.
      </p>

      <Heading>Our vision</Heading>
      <Statement>
        A circular economy that dramatically reduces the production and consumption of new stuff,
        and new waste, by transforming our relationship to our stuff.
      </Statement>
      <p>
        We want our customers to have the peace and satisfaction of a clear space, one that feels
        intentional and brings less stress.
      </p>
      <p>
        We want them to feel abundance, and to get their joy from moving stuff along rather than
        acquiring more of it. And we want them to feel the freedom of a healthier and more effective
        relationship to what they own.
      </p>
      <Points points={VISION} />

      <Heading>Our values</Heading>
      <Points points={VALUES} />

      {/* Rik's own words. Change them only with Rik. */}
      <Heading>Why I started STOR.IST</Heading>
      <p>
        I spent eight years on Nelson City Council. One of the questions we had to wrestle with was
        what to do with all the stuff we throw away. The question that’s stayed with me is how much
        of it we were still happy to own the day we put it away.
      </p>
      <p>
        In 2019, I founded Climate Caucus to bring local elected leaders together to tackle climate
        change. In 2025, the Recycling Council of British Columbia honoured me with the{' '}
        <a href="https://rcbc.ca/past-winners/" className={textLink}>
          Brock Macdonald Award
        </a>
        , which recognizes excellence in education, communication and outreach.
      </p>
      <p>I’m starting close to home, with the things in my own crawl space here in Nelson.</p>
      <p>
        <strong>Rik Logtenberg</strong>
        <br />
        Founder, STOR.IST · Nelson, British Columbia
      </p>
      <p className="border-t border-line-strong pt-6">
        <Link href="/founder-letter" className={textLink}>
          Read Rik’s promise to customers and investors
        </Link>
      </p>
    </StoryPage>
  );
}
