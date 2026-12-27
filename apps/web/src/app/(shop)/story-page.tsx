import Image, { type StaticImageData } from 'next/image';
import { NavLinks } from '@/components/nav-links';

const PAGES = [
  { href: '/about', label: 'Our mission' },
  { href: '/sustainability', label: 'Sustainability' },
  { href: '/founder-letter', label: 'Founder’s letter' },
  { href: '/investors', label: 'Investors' },
];

/** A page about STOR.IST itself: a title beside a photo, then a column to read. */
export function StoryPage({
  title,
  intro,
  picture,
  alt,
  children,
}: {
  title: string;
  intro: React.ReactNode;
  picture: StaticImageData;
  alt: string;
  children: React.ReactNode;
}) {
  return (
    <main>
      <div className="border-b border-line bg-ivory text-pine dark:bg-white dark:text-ink">
        <div className="mx-auto grid max-w-5xl md:grid-cols-[1.3fr_1fr]">
          <div className="flex flex-col justify-center px-5 py-14 md:py-24 md:pr-12">
            <h1 className="text-balance font-display text-5xl font-medium leading-none tracking-[-0.04em] sm:text-6xl">
              {title}
            </h1>
            <div className="mt-6 text-xl leading-relaxed">{intro}</div>
          </div>
          <div className="relative h-72 md:h-auto md:min-h-[28rem]">
            <Image
              src={picture}
              alt={alt}
              fill
              preload
              sizes="(min-width: 64rem) 28rem, (min-width: 48rem) 44vw, 100vw"
              className="object-cover"
            />
          </div>
        </div>
      </div>
      <nav
        aria-label="Pages about us"
        className="mx-auto max-w-2xl px-2 pt-8 md:px-5 [&_ul]:flex [&_ul]:flex-wrap"
      >
        <NavLinks links={PAGES} />
      </nav>
      <div className="mx-auto max-w-2xl space-y-5 px-5 pb-16 pt-8 text-lg leading-relaxed">
        {children}
      </div>
    </main>
  );
}

export function Heading({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-balance pt-8 font-display text-3xl font-medium leading-tight tracking-[-0.03em]">
      {children}
    </h2>
  );
}

/** A short list of named points, each with a line above it. */
export function Points({ points }: { points: readonly (readonly [name: string, text: string])[] }) {
  return (
    <dl className="border-b border-line-strong">
      {points.map(([name, text]) => (
        <div key={name} className="border-t border-line-strong py-5">
          <dt className="font-semibold">{name}</dt>
          <dd className="mt-1 text-ink-soft">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

export const textLink = 'font-semibold text-green underline';
