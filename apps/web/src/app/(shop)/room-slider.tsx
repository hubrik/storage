'use client';

import Image from 'next/image';
import { useState } from 'react';
import calm from './pictures/room-calm.webp';
import full from './pictures/room-full.webp';

const cover = 'object-cover object-[28%_60%] sm:object-[50%_60%]';

/** One room twice: with everything in it, and with only what is used. Sliding uncovers either. */
export function RoomSlider() {
  // How much of the picture shows the full room, in percent.
  const [shown, setShown] = useState(46);
  return (
    <div>
      <div className="relative aspect-[4/5] overflow-hidden bg-pine sm:aspect-[2/1]">
        <Image
          src={calm}
          alt="A quiet room with only an armchair, a guitar, a lamp, a rug, and a desk with a sewing machine under a picture"
          fill
          sizes="(min-width: 40rem) 100vw, 150vw"
          className={cover}
        />
        <Image
          src={full}
          alt="The same room and desk, now surrounded by skis, boxes, a bike, a tent, books and more pictures"
          fill
          sizes="(min-width: 40rem) 100vw, 150vw"
          className={cover}
          style={{ clipPath: `inset(0 ${100 - shown}% 0 0)` }}
        />
        <input
          type="range"
          min={0}
          max={100}
          value={shown}
          onChange={(e) => setShown(Number(e.target.value))}
          aria-label="Slide between the full room and the clear room"
          aria-valuetext={`${shown}% of the full room showing`}
          className="peer absolute inset-0 size-full cursor-ew-resize touch-pan-y opacity-0"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 w-[3px] -translate-x-1/2 bg-ivory"
          style={{ left: `${shown}%` }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 flex size-16 -translate-1/2 items-center justify-center rounded-full bg-orange text-pine outline-offset-4 outline-ivory peer-focus-visible:outline-3"
          style={{ left: `${shown}%` }}
        >
          <svg
            viewBox="0 0 24 24"
            className="size-8"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M8 7l-5 5 5 5M16 7l5 5-5 5" />
          </svg>
        </span>
      </div>
      <p className="mx-auto flex max-w-5xl justify-between gap-6 px-5 py-4 text-lg font-medium">
        <span>Everything at home</span>
        <span className="text-right">Room to breathe</span>
      </p>
    </div>
  );
}
