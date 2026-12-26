import Link from 'next/link';
import skis from '../pictures/skis-portrait.webp';
import { Heading, StoryPage, textLink } from '../story-page';

export const metadata = {
  title: 'About us',
  description:
    'Why Rik Logtenberg is building STOR.IST in Nelson, British Columbia, and what the art of keeping things means.',
};

// Rik's own words. Change them only with Rik.
export default function AboutPage() {
  return (
    <StoryPage
      title="Why I’m building STOR.IST"
      intro={<p>Rik Logtenberg, founder · Nelson, British Columbia</p>}
      picture={skis}
      alt="A pair of old wooden skis leaning against a dark green wall"
    >
      <p>
        I spent eight years on Nelson City Council. One of the questions we had to wrestle with was
        what to do with all the stuff we throw away.
      </p>
      <p>
        The question that’s stayed with me is how much of it we were still happy to own the day we
        put it away.
      </p>
      <p>
        Think of a pair of snowshoes. You lend them to a friend, get them back in April and tuck
        them behind the camping gear. A couple of winters go by. Somewhere across town, someone is
        looking up what it costs to try snowshoeing.
      </p>
      <p>
        I’m interested in what it would take for those two people to find each other. I’m equally
        interested in what it would take for you to remember those snowshoes on the first good snow
        day of the year.
      </p>

      <Heading>What we lose sight of</Heading>
      <p>
        I’m an environmentalist, and I worry about how much we consume. I also know the pleasure of
        buying something new. What fascinates me is how quickly that feeling can fade once we put
        the thing away.
      </p>
      <p>
        I think it’s possible to have a house full of things and still feel like we’re missing
        something. And I wonder how much of that feeling comes from losing sight of what we already
        have.
      </p>
      <p>
        That’s the idea I want to test with STOR.IST. If we could see our belongings at a glance,
        know where they are and easily put them to use, would we feel a little richer? Would we buy
        less? Could finding a good home for something give us just as much pleasure as buying it
        did?
      </p>

      <Heading>From city hall to the crawl space</Heading>
      <p>
        In 2019, I founded Climate Caucus to bring local elected leaders together to tackle climate
        change. We were working on big questions about how communities could cut emissions. A lot of
        the work came down to something very practical. Who’s already figured this out, and how do
        we connect them with someone who needs their help?
      </p>
      <p>
        In 2025, the Recycling Council of British Columbia honoured me with the{' '}
        <a href="https://rcbc.ca/past-winners/" className={textLink}>
          Brock Macdonald Award
        </a>
        , which recognizes excellence in education, communication and outreach. That meant a great
        deal to me. I’ve spent years trying to help people see what they can do together. As a
        software developer, I also get to build tools that make it easier to act on those
        possibilities.
      </p>
      <p>I’m starting close to home, with the things in my own crawl space here in Nelson.</p>
      <p>
        With STOR.IST, I want you to be able to open your phone, find those snowshoes and see
        exactly which bin they’re in. If you’re done with them, I want it to be just as easy to sell
        them or pass them along.
      </p>
      <p>
        There’s a kind of economic resilience in that simple exchange. One neighbour gets a little
        money back. Another gets out on the snow for a price they can afford. And we get another
        winter out of something our community already owns.
      </p>
      <p>
        That’s what I mean by <em>the art of keeping things</em>. Sometimes you keep the snowshoes.
        Sometimes you keep them in use.
      </p>
      <p>
        <strong>Rik Logtenberg</strong>
        <br />
        Founder, STOR.IST
      </p>
      <p className="border-t border-line-strong pt-6">
        <Link href="/how-it-works" className={textLink}>
          See how it works
        </Link>
      </p>
    </StoryPage>
  );
}
