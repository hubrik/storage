'use client';

import Image, { type StaticImageData } from 'next/image';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { HeroPicture } from './hero-order';
import chair from './pictures/hero-chair.webp';
import cube from './pictures/hero-cube.webp';
import door from './pictures/hero-door.webp';
import found from './pictures/hero-found.webp';
import gallery from './pictures/hero-gallery.webp';
import letters from './pictures/hero-letters.webp';
import rope from './pictures/hero-rope.webp';
import shelf from './pictures/hero-shelf.webp';
import skis from './pictures/hero-skis.webp';
import van from './pictures/hero-van.webp';

const PICTURES: Record<HeroPicture, { src: StaticImageData; alt: string }> = {
  rope: { src: rope, alt: 'A worn, coiled climbing rope hanging on a cream wall' },
  skis: { src: skis, alt: 'Old wooden skis leaning on a sunny wall among green summer leaves' },
  door: { src: door, alt: 'Someone leaving a calm, tidy house with one small bag' },
  van: { src: van, alt: 'A van with a canoe on its roof beside a misty mountain lake at dawn' },
  gallery: { src: gallery, alt: 'A guitar, a child’s bike and a paddle hung on a wall like art' },
  letters: { src: letters, alt: 'Two hands holding a bundle of old letters tied with a ribbon' },
  chair: { src: chair, alt: 'One well-loved armchair in an empty, sunlit room' },
  found: { src: found, alt: 'A woman at home smiling at an old camera she took out of a bin' },
  shelf: { src: shelf, alt: 'A shelf with a few things on it, one of them a small orange cube' },
  cube: { src: cube, alt: 'A large orange cube in a misty meadow, with warm light inside' },
};

/** How long each picture stays, in milliseconds. */
const STAY = 7000;

const REDUCED = '(prefers-reduced-motion: reduce)';
function onMotionChange(changed: () => void) {
  const query = window.matchMedia(REDUCED);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
}

/** The pictures at the top of the home page, fading from one to the next in the order given. */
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

  // One picture ahead, and only once the first is there: nobody downloads ten to see one.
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
