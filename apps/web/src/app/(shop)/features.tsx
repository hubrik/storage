import Image, { type StaticImageData } from 'next/image';
import Link from 'next/link';
import bike from './pictures/bike.webp';
import chair from './pictures/chair.webp';
import guitar from './pictures/guitar.webp';
import skis from './pictures/skis.webp';

type Feature = {
  name: string;
  text: string;
  link: { href: string; label: string };
  picture: StaticImageData;
  /** Drawn in lines on a 24 by 24 grid. */
  icon: string;
};

const FEATURES: Feature[] = [
  {
    name: 'Organize',
    text: 'Every thing gets a photo, a category and a place. Search by name and find it in seconds.',
    link: { href: '/create-account', label: 'Start organizing' },
    picture: guitar,
    icon: 'M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z',
  },
  {
    name: 'Move',
    text: 'Book a pickup and we move your things from home to our storage. Ask for any of it back.',
    link: { href: '/pickups', label: 'Book a pickup' },
    picture: skis,
    icon: 'M5 17H2.5V6H14v11H9M14 9.5h4l3.5 3.5v4H19M15 17h-1M9 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM19 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0z',
  },
  {
    name: 'Sell',
    text: 'Ready to let it go? Set your price. We list it, hand it to the buyer and pay you your share.',
    link: { href: '/stuff', label: 'Sell a thing' },
    picture: bike,
    icon: 'M4 4h8l8.5 8.5-8 8L4 12zM8.25 8.25h.01',
  },
  {
    name: 'Buy',
    text: 'Good things from people nearby. Pay online, then pick it up at our unit.',
    link: { href: '/shop', label: 'Visit the shop' },
    picture: chair,
    icon: 'M5 8h14l1 12H4zM8.5 10.5V7a3.5 3.5 0 0 1 7 0v3.5',
  },
];

/** The four things STOR.IST does, each a card that leads to it. */
export function Features() {
  return (
    <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
      {FEATURES.map(({ name, text, link, picture, icon }) => (
        <li
          key={name}
          className="group relative flex flex-col overflow-hidden rounded-3xl border border-line bg-white shadow-sm transition-shadow focus-within:shadow-xl hover:shadow-xl"
        >
          <div className="overflow-hidden bg-ivory">
            <Image
              src={picture}
              alt=""
              sizes="(min-width: 64rem) 15rem, (min-width: 40rem) 50vw, 100vw"
              className="aspect-[16/10] w-full sm:aspect-[5/4] object-cover transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100"
            />
          </div>
          <div className="flex flex-1 flex-col px-5 pb-5">
            <span className="relative -mt-7 flex size-14 items-center justify-center rounded-2xl bg-orange text-pine ring-4 ring-white">
              <svg
                viewBox="0 0 24 24"
                className="size-7"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d={icon} />
              </svg>
            </span>
            <h3 className="mt-4 font-display text-2xl font-bold">{name}</h3>
            <p className="mt-2 flex-1 text-ink-soft">{text}</p>
            {/* The link covers the whole card. */}
            <Link
              href={link.href}
              className="mt-3 inline-flex min-h-11 items-center gap-1.5 font-semibold text-green after:absolute after:inset-0 after:rounded-3xl"
            >
              {link.label}
              <span aria-hidden="true" className="transition-transform group-hover:translate-x-1">
                →
              </span>
            </Link>
          </div>
        </li>
      ))}
    </ul>
  );
}
