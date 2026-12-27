'use client';

import Image, { type StaticImageData } from 'next/image';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { HeroPicture } from './hero-order';
import chair from './pictures/gallery-chair.webp';
import childhood from './pictures/gallery-childhood.webp';
import fishing from './pictures/gallery-fishing.webp';
import guitar from './pictures/gallery-guitar.webp';
import hiking from './pictures/gallery-hiking.webp';
import kitchen from './pictures/gallery-kitchen.webp';
import music from './pictures/gallery-music.webp';
import quilt from './pictures/gallery-quilt.webp';
import sports from './pictures/gallery-sports.webp';
import tools from './pictures/gallery-tools.webp';
import winter from './pictures/gallery-winter.webp';

const PICTURES: Record<HeroPicture, { src: StaticImageData; alt: string }> = {
  chair: { src: chair, alt: 'An old green kitchen chair hung on a gallery wall like art' },
  childhood: {
    src: childhood,
    alt: 'A teddy bear, a kite and yellow rain boots hung on a gallery wall like art',
  },
  fishing: {
    src: fishing,
    alt: 'A fishing rod, a landing net and a straw hat hung on a gallery wall like art',
  },
  guitar: {
    src: guitar,
    alt: 'A guitar, a child’s bike and a paddle hung on a gallery wall like art',
  },
  hiking: {
    src: hiking,
    alt: 'A backpack, hiking boots and a denim jacket hung on a gallery wall like art',
  },
  kitchen: {
    src: kitchen,
    alt: 'A frying pan, a watering can and a rolling pin hung on a gallery wall like art',
  },
  music: {
    src: music,
    alt: 'A violin, a trumpet and a tambourine hung on a gallery wall like art',
  },
  quilt: { src: quilt, alt: 'An old patchwork quilt hung on a gallery wall like art' },
  sports: {
    src: sports,
    alt: 'A tennis racket, a skateboard and a baseball glove hung on a gallery wall like art',
  },
  tools: {
    src: tools,
    alt: 'A hand saw, a hammer and a stepladder hung on a gallery wall like art',
  },
  winter: {
    src: winter,
    alt: 'Snowshoes, a sled and wool mittens hung on a gallery wall like art',
  },
};

/** How long each picture stays, in milliseconds. */
const STAY = 7000;

const REDUCED = '(prefers-reduced-motion: reduce)';
function onMotionChange(changed: () => void) {
  const query = window.matchMedia(REDUCED);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
}

/** One gallery wall at the top of the home page, where what hangs there changes: the pictures fade from one to the next in the order given. */
export function HeroPictures({ order: given }: { order: HeroPicture[] }) {
  // A page that is read again from the server comes with another order. This one is kept.
  const [order] = useState(given);
  // Counts on past the last picture, so that it also says how many were seen.
  const [step, setStep] = useState(0);
  const [loaded, setLoaded] = useState<HeroPicture[]>([]);
  // What the visitor chose. Until then the pictures move, unless their device asks for less motion.
  const [choice, setChoice] = useState<boolean | null>(null);
  const still = useSyncExternalStore(
    onMotionChange,
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
  const playing = choice ?? !still;
  const at = step % order.length;
  const before = step > 0 ? (at - 1 + order.length) % order.length : -1;
  const nextReady = loaded.includes(order[(at + 1) % order.length]!);

  useEffect(() => {
    if (!playing || !nextReady) return;
    const timer = setTimeout(() => setStep(step + 1), STAY);
    return () => clearTimeout(timer);
  }, [playing, nextReady, step]);

  // One picture ahead, and only once the first is there: nobody downloads them all to see one.
  const wanted = loaded.length > 0 && playing ? step + 2 : step + 1;
  return (
    <>
      {order.slice(0, wanted).map((name, i) => (
        <Image
          key={name}
          src={PICTURES[name].src}
          alt={i === at ? PICTURES[name].alt : ''}
          fill
          preload={i === 0}
          sizes="(min-width: 64rem) 55vw, 100vw"
          onLoad={() => setLoaded((l) => (l.includes(name) ? l : [...l, name]))}
          // The new picture fades in over the one before it, which stays until it is covered.
          className={`object-cover ${
            i === at
              ? 'z-10 transition-opacity duration-[1500ms] motion-reduce:transition-none'
              : i === before
                ? ''
                : 'opacity-0'
          }`}
        />
      ))}
      <button
        type="button"
        onClick={() => setChoice(!playing)}
        aria-label={playing ? 'Pause the pictures' : 'Play the pictures'}
        className="absolute bottom-4 right-4 z-20 flex size-11 items-center justify-center rounded-full bg-pine/75 text-ivory outline-offset-2 outline-ivory hover:bg-pine"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden="true">
          <path d={playing ? 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z' : 'M8 5l11 7-11 7z'} />
        </svg>
      </button>
    </>
  );
}
