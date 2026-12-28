import letters from '../pictures/letters.webp';
import { NotAnOffer } from '../investors/not-an-offer';
import { Heading, Points, StoryPage, textLink } from '../story-page';

export const metadata = {
  title: 'A founder’s letter',
  description: 'What Rik Logtenberg, founder of STOR.IST, promises customers and investors.',
};

// Rik signs this and makes these promises in person. Change them only with Rik.
const TO_CUSTOMERS = [
  [
    'You’ll know what you have.',
    'Give a thing a photo and a place, and you can find it the evening before a trip, without an hour in the basement.',
  ],
  [
    'It stays your choice.',
    'You decide what to keep, what to sell and what to pass along to a friend.',
  ],
  [
    'Your home stays private.',
    'A household inventory is an intimate record. We’ll keep it private by default and let you choose what to share.',
  ],
  [
    'We’ll help you need less of us.',
    'When emptying a bin makes sense for you, we’ll help you do it, even though it lowers your bill.',
  ],
] as const;

const TO_INVESTORS = [
  [
    'Evidence before growth.',
    'Before we expand beyond Nelson, I’ll show you whether households renew, whether local routes cover their direct costs and whether useful goods actually return to use.',
  ],
  [
    'The whole result.',
    'I’ll share what we find, including where the economics and the environmental outcomes pull in different directions.',
  ],
  [
    'Impact you can trace.',
    'We’ll report confirmed reuse separately from estimates and publish our methods. You’ll be able to follow a number to its assumptions without seeing inside anyone’s home.',
  ],
] as const;

export default function FounderLetterPage() {
  return (
    <StoryPage
      title="My promise to you"
      intro={<p>A founder’s letter to our customers and investors</p>}
      picture={letters}
      alt="A stack of old letters tied with string"
    >
      <p>
        Imagine a customer empties her last storage bin. She’s sold the snowshoes her kids outgrew,
        brought the camping gear home and given the rest to a friend. Her monthly storage bill drops
        to zero.
      </p>
      <p>
        I want that to be a good day for her and for us. She still knows which bin holds the tent
        poles, so she has a reason to stay. That’s the business I’m building: one that earns its
        keep by helping people get more use out of what they already own.
      </p>
      <p>
        The bigger aim is a circular economy, where far less new stuff gets made, bought and thrown
        away. Here’s what I promise on the way there.
      </p>

      <Heading>To our customers</Heading>
      <Points points={TO_CUSTOMERS} />

      <Heading>To our investors</Heading>
      <Points points={TO_INVESTORS} />

      <p className="pt-3">
        If the customer who empties her last bin stays with us, we’ll have built something worth
        keeping.
      </p>
      <p>
        <strong>Rik Logtenberg</strong>
        <br />
        Founder, STOR.IST · Nelson, British Columbia
        <br />
        <a href="mailto:rik@stor.ist" className={textLink}>
          rik@stor.ist
        </a>
      </p>
      <NotAnOffer />
    </StoryPage>
  );
}
