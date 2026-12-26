import { getPublicHomePlan, getPublicPrices, listShopContacts } from '@storage/api';
import { count, shopSearchPath } from '@storage/core';
import Image from 'next/image';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  appInStore,
  appNote,
  GetAppButton,
  mainButton,
  secondButton,
} from '@/components/get-app-button';
import { currentUser } from '@/lib/auth';
import { publicClient } from '@/lib/supabase/public';
import { Features } from './features';
import { IPhone } from './iphone';
import canoe from './pictures/canoe.webp';
import knoll from './pictures/knoll.webp';
import room from './pictures/room-hero.webp';
import { Plans } from './plans';
import { PricePicker } from './price-picker';
import { Questions } from './questions';
import { RoomSlider } from './room-slider';

export const metadata = {
  title: { absolute: 'STOR.IST: the art of keeping things' },
  description:
    'We help you organize, store and even sell your stuff. Declutter your home, and find everything you keep on your phone.',
  alternates: { canonical: '/' },
};

const STEPS: { name: string; text: string }[] = [
  {
    name: 'Organize at home',
    text: 'Add your rooms, label your bins and take a photo of what is in them.',
  },
  {
    name: 'Choose what can go',
    text: 'Keep close what you use. Book a pickup for what you don’t need every day.',
  },
  {
    name: 'We do the carrying',
    text: 'We come to your door, photograph and label each thing, and take it to our storage.',
  },
  {
    name: 'Bring it home, or let it go',
    text: 'Pick a time to collect it, or set a price and we sell it.',
  },
];

type Way = { href: string; label: string };

/** What we would like a visitor to do. Someone signed in has an account, so `account` goes to it. */
function Actions({ account }: { account: Way }) {
  const toAccount = (
    <Link href={account.href} className={appInStore ? secondButton : mainButton}>
      {account.label}
    </Link>
  );
  // The main button is the one that works for everyone today.
  return (
    <div className="flex flex-wrap gap-3">
      {!appInStore && toAccount}
      <GetAppButton look={appInStore ? mainButton : secondButton} />
      {appInStore && toAccount}
    </div>
  );
}

const heading =
  'text-balance font-display text-4xl font-medium leading-[1.05] tracking-[-0.035em] sm:text-5xl lg:text-6xl';
/** The brand's ivory, which in the dark gives way to the surface of a card. */
const ivory = 'bg-ivory text-pine dark:bg-white dark:text-ink';

/** Null when this cannot be read: the page is still worth showing without it. */
const orNull = <T,>(what: string, read: Promise<T>): Promise<T | null> =>
  read.catch((e: unknown) => {
    console.error(what, e);
    return null;
  });

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ city?: string | string[] }>;
}) {
  // Links to a city, shared when this page was the shop and had no search page.
  const city = [(await searchParams).city].flat()[0];
  if (city) redirect(shopSearchPath({ city }));
  const db = publicClient();
  const [user, prices, plan, places] = await Promise.all([
    currentUser(),
    orNull('prices', getPublicPrices(db)),
    orNull('plan', getPublicHomePlan(db)),
    orNull('places', listShopContacts(db)),
  ]);
  const role = user?.role;
  const account: Way = !role
    ? { href: '/create-account', label: 'Create an Account' }
    : role === 'customer'
      ? { href: '/stuff', label: 'Go to My stuff' }
      : { href: '/admin', label: 'Go to the back office' };
  // Each place has its own price. With more places, this shows the first one.
  const [pickup = null] = (places ?? []).flatMap((p) =>
    p.city && p.pickup_price_cents !== null ? { city: p.city, cents: p.pickup_price_cents } : [],
  );
  const cities = [...new Set((places ?? []).flatMap((p) => p.city ?? []))];
  return (
    <main>
      <section className={`${ivory} lg:grid lg:min-h-[42rem] lg:grid-cols-[1fr_1.1fr]`}>
        <div className="flex flex-col justify-center px-5 py-14 lg:pl-[max(1.25rem,calc((100vw-64rem)/2+1.25rem))] lg:pr-12">
          <h1 className="font-display text-6xl font-medium leading-[0.98] tracking-[-0.045em] sm:text-7xl xl:text-8xl">
            The art of keeping things
          </h1>
          <p className="mt-7 max-w-md text-xl leading-relaxed">
            We help you organize, store and even sell your stuff. Declutter your home, make room for
            living, and find everything you keep on your phone.
          </p>
          <div className="mt-8">
            <Actions account={account} />
          </div>
          <p className="mt-5 max-w-md">
            {cities.length > 0 && (
              // Every place we have is in British Columbia.
              <strong className="font-medium">
                We’re starting in{' '}
                {new Intl.ListFormat('en-CA').format(cities.map((c) => `${c}, BC`))}, with more
                places soon.{' '}
              </strong>
            )}
            {appNote()}
          </p>
        </div>
        <div className="relative h-96 sm:h-[32rem] lg:h-auto">
          <Image
            src={room}
            alt="A quiet room with an armchair, a guitar, a lamp, a picture and a rug, and a view of a misty lake"
            fill
            preload
            sizes="(min-width: 64rem) 55vw, 100vw"
            className="object-cover object-[50%_60%]"
          />
        </div>
      </section>

      <section aria-labelledby="room" className="pt-20 lg:pt-32">
        <div className="mx-auto mb-10 grid max-w-5xl items-end gap-x-16 gap-y-5 px-5 md:grid-cols-2">
          <h2 id="room" className={heading}>
            Nothing here was thrown away.
          </h2>
          <p className="text-xl leading-relaxed text-ink-soft">
            It’s the same room. The skis, the tent, the books and the bike are photographed,
            labelled and resting somewhere safe. Slide to see where you started.
          </p>
        </div>
        <RoomSlider />
      </section>

      <section aria-labelledby="features" className="mx-auto max-w-5xl px-5 py-20 lg:py-28">
        <h2 id="features" className={heading}>
          Everything you own, looked after
        </h2>
        <p className="mb-10 mt-5 max-w-2xl text-xl text-ink-soft">
          Keep what matters close, and the rest out of the way. One account does it all.
        </p>
        <Features />
      </section>

      <section aria-labelledby="how" className="border-y border-line bg-white">
        <div className="mx-auto grid max-w-5xl gap-x-16 gap-y-10 px-5 py-20 md:grid-cols-2 lg:py-28">
          <div>
            <h2 id="how" className={heading}>
              Start at home. Move things out when you’re ready.
            </h2>
            <p className="mb-8 mt-5 text-xl leading-relaxed text-ink-soft">
              Know what you have first. Then what you don’t need every day can live with us, and you
              still see all of it on your phone.
            </p>
            <Image
              src={knoll}
              alt="Boots, a rope, a camera, letters and other things laid out in calm rows"
              sizes="(min-width: 48rem) 31rem, 100vw"
              className="aspect-[3/2] w-full rounded-xl object-cover"
            />
          </div>
          <ol className="border-b border-line-strong">
            {STEPS.map(({ name, text }, i) => (
              <li
                key={name}
                className="grid grid-cols-[4.5rem_1fr] items-start border-t border-line-strong py-7"
              >
                <span
                  aria-hidden="true"
                  className="font-display text-7xl font-medium leading-[0.85] tracking-[-0.05em]"
                >
                  {i + 1}
                </span>
                <div>
                  <h3 className="font-display text-2xl font-medium tracking-tight">{name}</h3>
                  <p className="mt-2 text-lg text-ink-soft">{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {plan && (
        <section aria-labelledby="plans" className="mx-auto max-w-5xl px-5 py-20 lg:py-28">
          <h2 id="plans" className={heading}>
            Organize your own home
          </h2>
          <p className="mb-10 mt-5 max-w-2xl text-xl text-ink-soft">
            Begin with {count(plan.free_rooms, 'room')} for free. Add the rest of the house when you
            want to.
          </p>
          <Plans
            plan={plan}
            buttons={
              role && role !== 'customer'
                ? null
                : {
                    free: role
                      ? { href: '/places', label: 'Go to My places' }
                      : { href: '/create-account', label: 'Start for free' },
                    unlimited: { href: '/places/plan', label: 'Get Unlimited' },
                  }
            }
          />
        </section>
      )}

      {prices && (
        <section aria-labelledby="prices" className={ivory}>
          <div className="mx-auto max-w-5xl px-5 py-20 lg:py-28">
            <h2 id="prices" className={heading}>
              What would you like out of the house?
            </h2>
            <p className="mt-5 text-xl">
              When you want something out, we store it. Tap a few things to see about what they cost
              to keep. Small things can share a bin.
            </p>
            <PricePicker
              prices={prices}
              pickup={pickup}
              action={
                role && role !== 'customer'
                  ? { ...account, look: mainButton }
                  : { href: '/pickups', label: 'Book a pickup', look: mainButton }
              }
            />
          </div>
        </section>
      )}

      <section aria-labelledby="app" className="overflow-hidden">
        <div className="mx-auto grid max-w-5xl items-center gap-x-16 gap-y-12 px-5 pt-20 md:grid-cols-2 lg:pt-28">
          <div className="md:pb-28">
            <h2 id="app" className={heading}>
              Out of the house. Still yours.
            </h2>
            <p className="mt-6 text-xl leading-relaxed text-ink-soft">
              Every thing we keep for you is on your phone, with its photo and its place. Search for
              it, bring it home, or let it go to someone who will use it.
            </p>
            <p className="mt-4 text-xl leading-relaxed text-ink-soft">
              If you sell something, your share goes toward your bill or to your bank.
            </p>
          </div>
          {/* The phone stands behind the edge of the section below. */}
          <div className="-mb-28 md:-mb-40">
            <IPhone />
          </div>
        </div>
      </section>

      <section
        aria-labelledby="questions"
        className="relative border-t border-line bg-white [&_:focus-visible]:outline-offset-0"
      >
        <div className="mx-auto grid max-w-5xl gap-x-16 gap-y-8 px-5 py-20 md:grid-cols-[1fr_1.4fr] lg:py-28">
          <h2 id="questions" className={heading}>
            Good questions
          </h2>
          <Questions />
        </div>
      </section>

      <section
        aria-labelledby="start"
        className="bg-pine text-ivory [&_:focus-visible]:outline-ivory"
      >
        <div className="mx-auto grid max-w-5xl items-end gap-x-16 gap-y-8 px-5 py-20 md:grid-cols-2 lg:py-28">
          <h2 id="start" className={heading}>
            Keeping things shouldn’t keep you from living.
          </h2>
          <div>
            <p className="mb-8 text-xl leading-relaxed">
              From travelling. From moving. From starting over. From changing our minds.
            </p>
            <Actions account={account} />
          </div>
        </div>
        <Image
          src={canoe}
          alt="Someone paddling a canoe across a still lake at dawn"
          sizes="(min-width: 40rem) 100vw, 150vw"
          className="aspect-[4/5] w-full object-cover object-[78%_50%] sm:aspect-[2/1]"
        />
      </section>
    </main>
  );
}
