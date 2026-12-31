import skis from '../pictures/skis-portrait.webp';
import { Heading, Points, StoryPage } from '../story-page';

export const metadata = {
  title: 'About us',
  description:
    'It should be easier to find something you already own than to buy it again. The mission, vision and values of STOR.IST.',
};

// Every word on this page is Rik's. Change them only with Rik.

const VISION = [
  [
    'Insurance gets easier.',
    'If you ever need to make a claim, you already have a photographic inventory of your belongings.',
  ],
  [
    'Selling and giving get easier.',
    'When you’re ready to let something go, its next home is close at hand.',
  ],
  [
    'Your things get new lives.',
    'The guitar you haven’t played in ten years becomes someone’s first instrument. The camping gear you forgot you owned becomes the beginning of a summer adventure.',
  ],
  [
    'Your space becomes yours again.',
    'The spare room becomes a studio. The garage becomes a workshop. And the things you love are still there when you need them.',
  ],
] as const;

const VALUES = [
  [
    'Peace',
    'A clear space lets you breathe. What’s there is there on purpose, and you know where to find the rest.',
  ],
  [
    'Care',
    <>
      Keeping means storing. It also means cherishing, preserving and protecting. A box labelled{' '}
      <em>Kitchen</em> might hold your grandmother’s favourite mixing bowl. We handle it with that
      in mind.
    </>,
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
    'A list of what’s in your home is an intimate record of your life. It’s private by default, and you choose what to share.',
  ],
  [
    'Honesty',
    'We say what we know and what we don’t. We’ll measure our environmental impact, share our results and be open about where we fall short.',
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
      title="The art of keeping things."
      intro={<p>It should be easier to find something you already own than to buy it again.</p>}
      picture={skis}
      alt="A pair of old wooden skis leaning against a dark green wall"
    >
      <Heading>Our mission</Heading>
      <Statement>
        To make it a delight to manage the things we own, while helping us consume less and waste
        less.
      </Statement>
      <p>
        Imagine opening your phone and asking your AI assistant,{' '}
        <em>“Where’s my camping stove?”</em>
      </p>
      <p>There it is. A photo, the exact bin it’s in, and a map showing you where to find it.</p>
      <p>
        Need a little more space at home? A few taps and someone will come and pick up the things
        you’d like put into storage. Getting them back is just as easy.
      </p>
      <p>
        Ready to sell something? See what it might be worth and list it across five online
        marketplaces in a matter of seconds.
      </p>
      <p>Bought something new? Take a photo, scan a QR code and put it away.</p>
      <p>That’s the experience we’re building with STOR.IST.</p>
      <p>
        <strong>Always knowing what you have, where it is and what it’s worth.</strong>
      </p>

      <Heading>Our vision</Heading>
      <Statement>
        A circular economy that dramatically reduces the need to produce, purchase and discard new
        things by transforming our relationship with the things we already own.
      </Statement>
      <p>
        We want people to experience the quiet satisfaction of a clear space. A home that feels
        intentional, where the things around you are there because you want them there.
      </p>
      <p>
        We want people to discover the abundance hiding in their own basements, closets and storage
        lockers.
      </p>
      <p>
        And we want passing something along to feel every bit as rewarding as bringing something new
        home.
      </p>
      <p>Because when you know what you have, all sorts of things become possible.</p>
      <Points points={VISION} />

      <Heading>Our values</Heading>
      <Points points={VALUES} />

      <Heading>From the founder</Heading>
      <p>
        I spent eight years on City Council in Nelson, British Columbia. One of the things that
        stayed with me was just how much time, money and ingenuity we devote as a society to dealing
        with our stuff once we’re finished with it.
      </p>
      <p>I became increasingly interested in what happens in the years before that.</p>
      <p>
        Over a lifetime, each of us accumulates an extraordinary collection of things. Treasures,
        tools, memories, abandoned hobbies, good intentions and the occasional mystery cable we’re
        afraid to throw away.
      </p>
      <p>
        Some of these things give us enormous comfort, security and joy. Others become a quiet
        burden on our attention.
      </p>
      <p>
        Every time we walk past a pile of boxes and think, <em>I really should go through those</em>
        , we feel a little of that weight. Over time, it becomes part of the background noise of our
        lives.
      </p>
      <p>And somewhere in those boxes are things we’d be delighted to rediscover.</p>
      <p>
        I’ve come to believe there’s a remarkable amount of untapped abundance in the things we
        already own. When they’re well organized, instantly retrievable and easily passed along,
        they become useful and full of possibility again.
      </p>
      <p>
        How many winters could someone have spent exploring the mountains in a pair of snowshoes
        that’s been sitting in a basement for a decade?
      </p>
      <p>
        As an environmentalist, I’m excited by the possibility that we could dramatically reduce our
        consumption simply by making it easier and more enjoyable to use what we already have.
      </p>
      <p>
        And on a much more personal level, I love the idea of walking into a room and feeling
        completely at peace with everything in it.
      </p>
      <p>That’s why I started STOR.IST.</p>
      <p>
        <strong>Rik Logtenberg</strong>
        <br />
        Founder, STOR.IST
        <br />
        Nelson, British Columbia, Canada
      </p>
    </StoryPage>
  );
}
