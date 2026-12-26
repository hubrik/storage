import { ITEM_CONDITIONS } from '@storage/core';
import Link from 'next/link';
import { InfoPage, Part } from '../info-page';
import { returnPeriod } from '../returns';

export const metadata = {
  title: 'How it works',
  description:
    'How organizing your home works, by yourself or with our help, and how storing and buying work.',
};

const ORGANIZING_YOURSELF = [
  ['Add your rooms', 'Create an account, then add your rooms, shelves and bins.'],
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

const STORING = [
  ['Pick a day', 'Book a pickup in the app or on this website.'],
  ['We come to your door', 'We photograph and label each thing, then take it with us.'],
  ['See it all on your phone', 'Every thing has its photo and its place. Search for it by name.'],
  ['Bring it home, or sell it', 'Pick a time to collect it, or set a price and we sell it.'],
] as const;

const BUYING = [
  ['Find something', 'Every photo shows the thing itself. There is one of each.'],
  ['Pay by card', 'The price you see is what you pay. We put it aside for you at once.'],
  ['Pick a time', 'Book a collection time on your order page. The address is there too.'],
  ['Collect it', 'It is waiting at the front. Look it over before you take it home.'],
] as const;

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
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col rounded-xl border border-line-strong bg-white p-5">
      <h3 className="mb-4 font-display text-lg font-bold">{title}</h3>
      <Steps steps={steps} />
      <div className="mt-auto pt-5">{children}</div>
    </section>
  );
}

export default async function HowItWorksPage() {
  const returns = await returnPeriod();
  return (
    <InfoPage title="How it works">
      <p className="mt-3 text-lg">
        Start by organizing what you have at home. When you want something out of the house, we
        store it. When you no longer need it, we sell it for you in our shop.
      </p>
      <Part title="Organizing">
        <p>First, choose how you’d like to start.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Way title="Do it yourself" steps={ORGANIZING_YOURSELF}>
            <Link href="/#plans" className="font-semibold text-green underline">
              See the plans
            </Link>
          </Way>
          <Way title="Have someone come" steps={ORGANIZING_WITH_US}>
            <p>
              Coming soon: we aren’t taking bookings for this yet.{' '}
              <Link href="/contact" className="font-semibold text-green underline">
                Tell us if you’re interested
              </Link>
            </p>
          </Way>
        </div>
      </Part>
      <Part title="Storing">
        <Steps steps={STORING} />
        <p>
          <Link href="/#prices" className="font-semibold text-green underline">
            See what it costs
          </Link>
        </p>
      </Part>
      <Part title="Buying">
        <Steps steps={BUYING} />
        {returns && (
          <p>
            Changed your mind? Return it within {returns} of collecting it.{' '}
            <Link href="/returns" className="font-semibold text-green underline">
              How returns work
            </Link>
          </p>
        )}
      </Part>
      <Part title="What the condition means">
        <p>We look at each thing ourselves before it goes in the shop, and give it one of these.</p>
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
          Ask on its page. We have it here, so we can go and look. You never have to deal with the
          person who owns it, and they never see who you are.
        </p>
        <p>
          <Link href="/contact" className="font-semibold text-green underline">
            Contact us
          </Link>{' '}
          about anything else.
        </p>
      </Part>
    </InfoPage>
  );
}
