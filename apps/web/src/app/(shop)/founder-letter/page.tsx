import letters from '../pictures/letters.webp';
import { NotAnOffer } from '../investors/not-an-offer';
import { Heading, StoryPage, textLink } from '../story-page';

export const metadata = {
  title: 'A founder’s letter',
  description:
    'Rik Logtenberg writes to circular economy and impact investors about STOR.IST and the art of keeping things.',
};

// Rik's own words. Change them only with Rik. What was left out, and why, is under "About us and
// investors" in docs/decisions.md.
export default function FounderLetterPage() {
  return (
    <StoryPage
      title="A founder’s letter"
      intro={<p>To circular economy and impact investors</p>}
      picture={letters}
      alt="A stack of old letters tied with string"
    >
      <p>
        Imagine a customer empties her last storage bin. She’s sold the snowshoes her kids outgrew,
        brought the camping gear home and given the rest to a friend. Her monthly storage bill drops
        to zero.
      </p>
      <p>
        <strong>Would she still pay us?</strong>
      </p>
      <p>
        I’m building STOR.IST around the idea that she would. She still wants to know which bin
        holds the tent poles, what size ski boots she has for next winter and which items she can
        pass along. The more useful that record becomes, the more reason she has to keep it.
      </p>
      <p>
        That’s the commercial opportunity I see in the circular economy. We can earn recurring
        revenue by helping people get more use out of what they already own.
      </p>

      <Heading>Before anything goes up for sale</Heading>
      <p>
        During eight years on Nelson City Council, I spent a lot of time thinking about what happens
        to things when people throw them away. As founder of Climate Caucus, I worked with local
        leaders on ways to cut emissions. As a software developer, I kept coming back to an earlier
        moment in the life of an object.
      </p>
      <p>
        It’s the evening before a trip. You can’t find the gear you need. It takes seconds to look
        up a replacement and an hour to search the basement.
      </p>
      <p>What if we could reverse that?</p>
      <p>
        STOR.IST Home gives households a searchable photo catalogue of their belongings and where
        they keep them. The same record that helps someone find a pair of snowshoes in November can
        become a resale listing in March. The owner has already done much of the work a marketplace
        would otherwise ask them to do just as they’re deciding whether selling is worth the
        trouble.
      </p>
      <p>
        I think there’s a deeper possibility here, too. When people can see how much they have, they
        may feel less inclined to buy more. We want to learn whether rediscovering a favourite piece
        of gear or seeing another family enjoy it can be as satisfying as buying something new.
      </p>

      <Heading>Two ways to grow</Heading>
      <p>
        Home gives us a way to reach households across Canada through a monthly subscription. We can
        test demand in a new city before committing to a single pickup route. The first commercial
        test is whether people keep paying after the initial burst of organizing wears off.
      </p>
      <p>
        In Nelson, BC, we’ll also test pickup, storage by item and return delivery through a local
        facility partner. Customers can move belongings between home and storage without rebuilding
        their catalogue. When they sell through the marketplace, we earn a commission.
      </p>
      <p>
        Storage fees give us a financial incentive to keep bins full. Home subscriptions and resale
        commissions give us a reason to help customers empty them. We’ll compare retention and
        contribution margin across households as their storage needs change, including what we spend
        on acquisition, handling and delivery. That’s how we’ll learn whether the business can
        thrive when customers need less space.
      </p>

      <Heading>What investors should expect us to show</Heading>
      <p>
        <strong>Environmental impact.</strong> A family buying used snowshoes might otherwise have
        bought new ones. They might also have borrowed a pair. We’ll ask what they would have done
        and follow up to learn whether they used them. We’ll report confirmed reuse separately from
        estimates of avoided emissions, plastic and disposal. Any climate comparison will account
        for the extra trips and storage involved.
      </p>
      <p>
        <strong>Household and community resilience.</strong> If the family would otherwise have gone
        without, the climate benefit may be small. The social benefit could be the first winter they
        can afford to go snowshoeing together. We’ll track access, buyer costs and seller proceeds
        after fees, alongside how often local handoffs succeed.
      </p>
      <p>
        <strong>Trust and accountability.</strong> A household inventory is an intimate record.
        We’ll keep it private by default and let owners choose what to share. Investors should be
        able to trace an impact estimate to its assumptions without seeing inside anyone’s home.
        We’ll disclose missing responses, publish our methods and report cases where delivery costs
        outweigh the environmental benefit.
      </p>

      <Heading>What comes first</Heading>
      <p>
        We’ll start with my own crawl space, expand to a small group of households and then test
        commercial service with a storage partner. Our first customers will come through local
        relationships and word of mouth.
      </p>
      <p>
        Before seeking regional expansion capital, we want evidence that households renew Home, that
        local routes cover their direct costs and that useful goods actually return to use. We’ll
        share the results for each, including where the economics and environmental outcomes pull in
        different directions.
      </p>
      <p>
        If the customer who empties her last bin stays with us, we’ll have a reason to help every
        customer do the same whenever it makes sense for them.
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
