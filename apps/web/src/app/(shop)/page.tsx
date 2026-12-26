import { shopSearchPath } from '@storage/core';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { appNote, GetAppButton } from '@/components/get-app-button';
import { PhonePicture } from './phone-picture';

export const metadata = {
  title: { absolute: 'STOR.IST: the art of keeping things' },
  description:
    'We collect your things, photograph each one and look after them. See them all in the app, and ask for anything back.',
  alternates: { canonical: '/' },
};

const STEPS = [
  [
    'We’ll come and get it.',
    'Book a pickup in the app. We collect your things from your home on the day you choose.',
  ],
  [
    'Every thing has its place.',
    'We photograph and label each one, so we always know where it is.',
  ],
  [
    'Out of the house. Still yours.',
    'Look through everything on your phone or on this website, and search it by name.',
  ],
  ['Winter’s here. So are your skis.', 'Ask for a thing back in the app or here, and pick a time.'],
] as const;

// Rik's own words, from the brand messaging guide. Keep them exact.
const KEPT = [
  'The skis you only use in winter.',
  'The guitar you’re going to learn to play.',
  'The letters your mother wrote you.',
  'The tools for your next big idea.',
  'The furniture you’ll need when you finally settle down.',
];

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ city?: string | string[] }>;
}) {
  // Links to a city, shared when this page was the shop and had no search page.
  const city = [(await searchParams).city].flat()[0];
  if (city) redirect(shopSearchPath({ city }));
  return (
    <main>
      <section className="bg-pine text-ivory [&_:focus-visible]:outline-ivory">
        <div className="mx-auto grid max-w-5xl items-center gap-12 px-5 py-14 md:grid-cols-[1.2fr_1fr] md:py-20">
          <div>
            <h1 className="font-display text-5xl font-bold leading-[1.05] tracking-tight sm:text-6xl lg:text-7xl">
              Own things.
              <br />
              Stay free.
            </h1>
            <p className="mt-6 max-w-md text-lg leading-relaxed">
              Get everything you keep in order. We collect your things, photograph each one and look
              after them. You see it all in the app, and ask for anything back when you want it.
            </p>
            <p className="mt-8 font-semibold">Start getting organized</p>
            <div className="mt-3">
              <GetAppButton />
            </div>
            <p className="mt-3 text-sm">{appNote()}</p>
          </div>
          <PhonePicture />
        </div>
      </section>

      <section aria-labelledby="how" className="mx-auto max-w-5xl px-5 py-16">
        <h2 id="how" className="font-display text-3xl font-bold">
          How keeping works
        </h2>
        <ol className="mt-8 grid gap-x-10 gap-y-8 sm:grid-cols-2">
          {STEPS.map(([line, text]) => (
            <li key={line} className="border-t-2 border-pine pt-4">
              <h3 className="font-display text-xl font-bold">{line}</h3>
              <p className="mt-2 text-ink-soft">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="worth" className="bg-ivory text-pine">
        <div className="mx-auto max-w-5xl px-5 py-16">
          <h2 id="worth" className="font-display text-4xl font-bold sm:text-5xl">
            Some things are worth keeping.
          </h2>
          <div className="mt-8 grid gap-8 text-lg leading-relaxed md:grid-cols-2">
            <ul>
              {KEPT.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <div className="space-y-4">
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

      <section aria-labelledby="let-go" className="mx-auto max-w-5xl px-5 pb-6 pt-16">
        <h2 id="let-go" className="font-display text-3xl font-bold">
          Ready to let it go?
        </h2>
        <p className="mt-3 max-w-xl text-lg">
          When you change your mind about a thing, we can sell it for you. You decide, and you set
          the price. It goes in our shop, where someone nearby can find it.
        </p>
        <Link
          href="/shop"
          className="mt-5 inline-flex min-h-12 items-center rounded-xl border border-field bg-white px-5 font-semibold hover:border-ink"
        >
          Visit the shop
        </Link>
      </section>
    </main>
  );
}
