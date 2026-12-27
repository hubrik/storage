import Link from 'next/link';
import skis from '../pictures/skis-portrait.webp';
import { Heading, Points, StoryPage, textLink } from '../story-page';

export const metadata = {
  title: 'About us',
  description:
    'The mission, vision and values of STOR.IST: helping people see what they have, put it to use and pass it along.',
};

const VALUES = [
  [
    'Care',
    'Keeping means storing. It also means cherishing, preserving and protecting. Each thing matters to someone, and we handle it that way.',
  ],
  [
    'Freedom',
    'You decide what stays and what goes. Keeping things shouldn’t keep you from living, moving or changing your mind.',
  ],
  ['Use', 'Sometimes you keep the snowshoes. Sometimes you keep them in use.'],
  [
    'Privacy',
    'A list of what’s in your home is an intimate record. It’s private by default, and you choose what to share.',
  ],
  [
    'Honesty',
    'We say what we know and what we don’t. We’ll share our results, including the ones that didn’t go our way.',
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
      <Heading>Our mission</Heading>
      <Statement>
        To help people see what they have, put it to use and pass it along when they’re done.
      </Statement>
      <p>
        Open your phone, find the snowshoes and see exactly which bin they’re in. If you’re done
        with them, it should be just as easy to sell them or pass them along.
      </p>

      <Heading>Our vision</Heading>
      <Statement>Communities that feel richer with what they already own.</Statement>
      <p>
        One neighbour gets a little money back. Another gets out on the snow for a price they can
        afford. And we get another winter out of something our community already owns.
      </p>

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
