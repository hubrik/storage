import { shopSearchPath } from '@storage/core';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { appNote, GetAppButton } from '@/components/get-app-button';
import { currentUser } from '@/lib/auth';
import { Features } from './features';
import { IPhone } from './iphone';

export const metadata = {
  title: { absolute: 'STOR.IST: the art of keeping things' },
  description:
    'We help you organize, store and even sell your stuff. Declutter your home, and find everything you keep on your phone.',
  alternates: { canonical: '/' },
};

const STEPS = [
  ['Create an account', 'All you need is your email. Use it in the app and on this website.'],
  ['Book a pickup', 'Pick a day. We come to your door, then photograph and label each thing.'],
  ['Enjoy the space', 'See it all on your phone. Bring it home, or sell it, whenever you like.'],
] as const;

// Rik's own words, from the brand messaging guide. Keep them exact.
const KEPT = [
  'The skis you only use in winter.',
  'The guitar you’re going to learn to play.',
  'The letters your mother wrote you.',
  'The tools for your next big idea.',
  'The furniture you’ll need when you finally settle down.',
];

type Way = { href: string; label: string };

/** What we would like a visitor to do. Someone signed in has an account, so `second` goes to it. */
function Actions({ second }: { second: Way }) {
  return (
    <div className="flex flex-wrap gap-3">
      <GetAppButton />
      <Link
        href={second.href}
        className="inline-flex min-h-14 items-center rounded-xl border-2 border-ivory px-7 text-lg font-bold text-ivory hover:bg-ivory hover:text-pine"
      >
        {second.label}
      </Link>
    </div>
  );
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ city?: string | string[] }>;
}) {
  // Links to a city, shared when this page was the shop and had no search page.
  const city = [(await searchParams).city].flat()[0];
  if (city) redirect(shopSearchPath({ city }));
  const role = (await currentUser())?.role;
  const second: Way = !role
    ? { href: '/create-account', label: 'Create an Account' }
    : role === 'customer'
      ? { href: '/stuff', label: 'Go to My stuff' }
      : { href: '/admin', label: 'Go to the back office' };
  return (
    <main>
      <section className="overflow-hidden bg-pine text-ivory [&_:focus-visible]:outline-ivory">
        <div className="mx-auto grid max-w-5xl items-center gap-14 px-5 py-14 md:grid-cols-[1.25fr_1fr] md:py-20">
          <div>
            <h1 className="font-display text-5xl font-bold leading-[1.05] tracking-tight sm:text-6xl lg:text-7xl">
              The art of keeping things
            </h1>
            <p className="mt-6 max-w-lg text-xl leading-relaxed">
              We help you organize, store and even sell your stuff. Declutter your home, make room
              for living, and find everything you keep on your phone.
            </p>
            <div className="mt-8">
              <Actions second={second} />
            </div>
            <p className="mt-4 text-sm">{appNote()}</p>
          </div>
          <IPhone />
        </div>
      </section>

      <section aria-labelledby="features" className="mx-auto max-w-5xl px-5 py-20">
        <h2
          id="features"
          className="text-balance font-display text-4xl font-bold tracking-tight sm:text-5xl"
        >
          Everything you own, looked after
        </h2>
        <p className="mb-10 mt-4 max-w-2xl text-balance text-lg text-ink-soft">
          Keep what matters close, and the rest out of the way. One account does it all.
        </p>
        <Features />
      </section>

      <section aria-labelledby="how" className="border-y border-line bg-white">
        <div className="mx-auto max-w-5xl px-5 py-20">
          <h2 id="how" className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
            Three steps to a lighter home
          </h2>
          <ol className="mt-10 grid gap-10 md:grid-cols-3">
            {STEPS.map(([name, text], i) => (
              <li key={name}>
                <span
                  aria-hidden="true"
                  className="flex size-20 items-center justify-center rounded-full bg-pine font-display text-5xl font-bold text-ivory"
                >
                  {i + 1}
                </span>
                <h3 className="mt-5 font-display text-xl font-bold">{name}</h3>
                <p className="mt-2 text-ink-soft">{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section aria-labelledby="worth" className="bg-ivory text-pine dark:bg-white dark:text-ink">
        <div className="mx-auto max-w-5xl px-5 py-20">
          <h2
            id="worth"
            className="font-display text-balance text-4xl font-bold tracking-tight sm:text-5xl lg:text-6xl"
          >
            Some things are worth keeping.
          </h2>
          <div className="mt-10 grid gap-10 md:grid-cols-[1.2fr_1fr] md:gap-16">
            <ul className="divide-y divide-pine/20 border-y border-pine/20 dark:divide-field/50 dark:border-field/50 font-display text-xl sm:text-2xl">
              {KEPT.map((line) => (
                <li key={line} className="py-4">
                  {line}
                </li>
              ))}
            </ul>
            <div className="space-y-4 text-lg leading-relaxed">
              <p>
                The things we keep tell the story of who we are, where we’ve been and who we might
                become.
              </p>
              <p>But keeping things shouldn’t keep us from living.</p>
              <p>From travelling. From moving. From starting over. From changing our minds.</p>
              <p>We believe you can live lightly and still hold onto the things that matter.</p>
              <p className="font-bold">That’s the art of keeping things.</p>
            </div>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="start"
        className="bg-pine text-ivory [&_:focus-visible]:outline-ivory"
      >
        <div className="mx-auto flex max-w-5xl flex-col gap-8 px-5 py-16 lg:flex-row lg:items-center lg:justify-between">
          <h2 id="start" className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
            Start getting organized
          </h2>
          <Actions second={second} />
        </div>
      </section>
    </main>
  );
}
