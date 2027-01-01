import { ITEM_CONDITIONS } from '@storage/core';
import Link from 'next/link';
import { InfoPage, Part } from '../info-page';
import { returnPeriod } from '../returns';

export const metadata = {
  title: 'How it works',
  description:
    'Organize and store things in your own space, plan pickups and drop-offs, and sell what you no longer need in our shop or on other sites.',
};

const ORGANIZING_YOURSELF = [
  ['Add your rooms', 'Create an account, then add your rooms, lockers and bins.'],
  ['Label your bins', 'Print labels on this website, so a scan shows what is inside.'],
  ['Take photos', 'Give each thing a photo and a place, one bin at a time.'],
  ['Find it on your phone', 'Search for a thing by name, and see exactly where it is.'],
] as const;

// Nobody can book this yet, and it has no price. The note under these steps says so.
const ORGANIZING_WITH_US = [
  ['Pick a day', 'Book a time for someone to come to your home.'],
  ['We come to you', 'Show us where you would like to start.'],
  ['We do the organizing', 'We photograph and label each thing, and give it a place in your home.'],
  ['See it all on your phone', 'Every thing has its photo and its place. Search for it by name.'],
] as const;

const linkStyle = 'font-semibold text-green underline';

// Hosting is by invitation (settings.hosts_open and host_booking_open are off). Change the last lines
// here once anyone can become a host or find one.
const STORING: readonly Choice[] = [
  [
    'In your own space',
    'Your rooms, basement or garage. You keep things where they are, and your phone knows where each one is. Move something, and you change its place in a few taps.',
  ],
  [
    'Together with others',
    'Share a space with your family or a team. Each thing still shows whose it is, so you can look after something for someone else.',
  ],
  [
    'For other people, as a host',
    <>
      Have room to spare? Store other people’s things in it, at prices you set. You check the list
      together when things come in and when they go home. Hosting is by invitation for now.{' '}
      <Link href="/contact" className={linkStyle}>
        Tell us if you’re interested
      </Link>
    </>,
  ],
  [
    'With us',
    <>
      When you want something out of the house, we can keep it in our own storage.{' '}
      <Link href="/#prices" className={linkStyle}>
        See what it costs
      </Link>
    </>,
  ],
];

// The four choices on the Transfer page, by the same names.
const MOVING: readonly Choice[] = [
  ['Pick up', 'We come to your door and take things to storage.'],
  ['Drop off', 'You bring things to storage at a time you choose.'],
  ['Deliver', 'We bring a bin from storage back to your door.'],
  ['Retrieve', 'You collect things from storage at a time you choose.'],
];

const SELLING_IN_OUR_SHOP = [
  ['Set your price', 'Add photos, a few words and what shipping costs.'],
  ['We put it in the shop', 'The buyer pays us by card, and we tell you where to send it.'],
  ['You send it', 'It goes straight from your home to the buyer.'],
  ['You get paid', 'Once it has arrived, the money is yours, less our fee.'],
] as const;

const SELLING_ELSEWHERE = [
  ['Pick a site', 'Facebook Marketplace, Kijiji, eBay, Poshmark, Depop or another one.'],
  ['Take the words and photos', 'We have them ready for you to copy and save.'],
  ['Post it', 'Use your own account there. You deal with the buyer yourself.'],
  ['Keep track', 'We remember where you posted it, so you can take it down once it sells.'],
] as const;

const BUYING = [
  ['Find something', 'Every photo shows the thing itself. There is one of each.'],
  [
    'Pay by card',
    'You see the price, and any shipping, before you pay. Then it is put aside for you.',
  ],
  [
    'Get it',
    'If it is in our storage, you book a time to collect it. If it is at its owner’s home, they send it to you.',
  ],
  ['Look it over', 'If it is not as described, tell us on your order page.'],
] as const;

type Choice = readonly [name: string, text: React.ReactNode];

/** Things to choose from, in no order. */
function Choices({ choices }: { choices: readonly Choice[] }) {
  return (
    <dl className="divide-y divide-line rounded-xl border border-line bg-white px-4">
      {choices.map(([name, text]) => (
        <div key={name} className="py-3">
          <dt className="font-semibold">{name}</dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  );
}

function Steps({ steps }: { steps: readonly (readonly [name: string, text: string])[] }) {
  return (
    <ol className="space-y-3">
      {steps.map(([name, text], i) => (
        <li key={name} className="flex gap-3">
          <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-green-tint font-bold text-green-dark"
          >
            {i + 1}
          </span>
          <span>
            <strong>{name}.</strong> {text}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Way({
  title,
  steps,
  children,
}: {
  title: string;
  steps: React.ComponentProps<typeof Steps>['steps'];
  children?: React.ReactNode;
}) {
  return (
    <section className="flex flex-col rounded-xl border border-line-strong bg-white p-5">
      <h3 className="mb-4 font-display text-lg font-bold">{title}</h3>
      <Steps steps={steps} />
      {children && <div className="mt-auto pt-5">{children}</div>}
    </section>
  );
}

export default async function HowItWorksPage() {
  const returns = await returnPeriod();
  return (
    <InfoPage title="How it works">
      <p className="mt-3 text-lg">
        Most things are stored by the people who own them, at home. STOR.IST helps you keep track of
        it all, plan the day when something has to move, and sell what you no longer need.
      </p>
      <Part title="Organizing">
        <p>First, choose how you’d like to start.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Way title="Do it yourself" steps={ORGANIZING_YOURSELF}>
            <Link href="/#plans" className={linkStyle}>
              See the plans
            </Link>
          </Way>
          <Way title="Have someone come" steps={ORGANIZING_WITH_US}>
            <p>
              Coming soon: we aren’t taking bookings for this yet.{' '}
              <Link href="/contact" className={linkStyle}>
                Tell us if you’re interested
              </Link>
            </p>
          </Way>
        </div>
      </Part>
      <Part title="Storing">
        <p>You do most of the storing yourself. Choose what fits each thing.</p>
        <Choices choices={STORING} />
      </Part>
      <Part title="Pickup and drop-off">
        <p>
          When things go to our storage or come back, pick a day in the app or on this website. We
          show what is booked, and which things are part of it.
        </p>
        <Choices choices={MOVING} />
        <p>
          <Link href="/transfer" className={linkStyle}>
            Plan a pickup or drop-off
          </Link>
        </p>
      </Part>
      <Part title="Selling">
        <p>Sell what you have at home in our shop, on other sites, or both.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Way title="In our shop" steps={SELLING_IN_OUR_SHOP} />
          <Way title="On other sites" steps={SELLING_ELSEWHERE} />
        </div>
        <p>
          Is it in our storage? Then you only set the price. We put it in the shop, hand it to the
          buyer and pay you your share.
        </p>
      </Part>
      <Part title="Buying">
        <Steps steps={BUYING} />
        {returns && (
          <p>
            Changed your mind about something you collected from us? Return it within {returns}.{' '}
            <Link href="/returns" className={linkStyle}>
              How returns work
            </Link>
          </p>
        )}
      </Part>
      <Part title="What the condition means">
        <p>
          Each thing in the shop has one of these. We choose it for what is in our storage. For what
          is sold from home, its owner does.
        </p>
        <dl className="divide-y divide-line rounded-xl border border-line bg-white px-4">
          {ITEM_CONDITIONS.map((c) => (
            <div key={c.key} className="py-3">
              <dt className="font-semibold">{c.label}</dt>
              <dd>{c.meaning}</dd>
            </div>
          ))}
        </dl>
      </Part>
      <Part title="Asking about a thing">
        <p>
          If it is in our storage, ask on its page, and we go and look. You never have to deal with
          the person who owns it, and they never see who you are. You cannot ask about things sold
          from home yet, so read the description well.
        </p>
        <p>
          <Link href="/contact" className={linkStyle}>
            Contact us
          </Link>{' '}
          about anything else.
        </p>
      </Part>
    </InfoPage>
  );
}
