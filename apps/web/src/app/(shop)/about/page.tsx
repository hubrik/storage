import { ITEM_CONDITIONS } from '@storage/core';
import Link from 'next/link';
import { InfoPage, Part } from '../info-page';
import { returnPeriod } from '../returns';

export const metadata = {
  title: 'How it works',
  description: 'Where the things in the shop come from, how we check them, and how you get them.',
};

const STEPS = [
  ['Find something', 'Every photo shows the thing itself. There is one of each.'],
  ['Pay by card', 'The price you see is what you pay. We put it aside for you at once.'],
  ['Pick a time', 'Book a collection time on your order page. The address is there too.'],
  ['Collect it', 'It is waiting at the front. Look it over before you take it home.'],
] as const;

export default async function AboutPage() {
  const returns = await returnPeriod();
  return (
    <InfoPage title="How it works">
      <p className="mt-3 text-lg">
        Local households store their things with us. When they no longer need something, we sell it
        for them here.
      </p>
      <Part title="Buying">
        <ol className="space-y-3">
          {STEPS.map(([name, text], i) => (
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
