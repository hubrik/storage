import Image from 'next/image';
import app from './pictures/app-my-stuff.webp';

/**
 * The customer app in an iPhone. The screen is a picture of the real app, with sample things in it.
 * The app is light, so the edges of the screen are too, also in dark mode.
 */
export function IPhone() {
  return (
    <div className="relative mx-auto w-full max-w-[19rem]">
      {/* The buttons on its sides. */}
      <span
        aria-hidden="true"
        className="absolute -left-[3px] top-[17%] h-7 w-1 rounded-l bg-[#6d716e]"
      />
      <span
        aria-hidden="true"
        className="absolute -left-[3px] top-[24%] h-12 w-1 rounded-l bg-[#6d716e]"
      />
      <span
        aria-hidden="true"
        className="absolute -left-[3px] top-[33%] h-12 w-1 rounded-l bg-[#6d716e]"
      />
      <span
        aria-hidden="true"
        className="absolute -right-[3px] top-[27%] h-20 w-1 rounded-r bg-[#6d716e]"
      />
      <div className="relative rounded-[3.4rem] bg-linear-to-br from-[#a9ada9] via-[#5b5f5c] to-[#8d918e] p-[3px] shadow-[0_40px_80px_-20px_rgb(0_0_0/0.7)]">
        <div className="rounded-[3.25rem] bg-black p-[9px]">
          <div className="overflow-hidden rounded-[2.7rem] bg-[#f6f5f1]">
            <div
              aria-hidden="true"
              className="relative flex h-11 items-center justify-between px-7 text-[0.8rem] font-semibold text-[#1b1f1d]"
            >
              9:41
              <span className="absolute left-1/2 top-2.5 h-6 w-[5.2rem] -translate-x-1/2 rounded-full bg-black" />
              <svg viewBox="0 0 48 12" className="h-3 w-12" fill="currentColor">
                <path d="M0 8h2.6v4H0zM4 5.6h2.6V12H4zM8 3h2.6v9H8zM12 .4h2.6V12H12z" />
                <rect
                  x="22.5"
                  y="1"
                  width="21"
                  height="10"
                  rx="3"
                  fill="none"
                  stroke="currentColor"
                />
                <rect x="24.2" y="2.7" width="17.6" height="6.6" rx="1.6" />
                <path d="M45 4.2c1.6.5 1.6 3.1 0 3.6z" />
              </svg>
            </div>
            <Image
              src={app}
              alt="The STOR.IST app on an iPhone, open at My stuff: a guitar, skis and a tent in storage, and a child’s bike for sale"
              sizes="19rem"
              preload
              className="block w-full"
            />
            <div aria-hidden="true" className="flex h-5 items-center justify-center bg-[#fff]">
              <span className="h-1 w-28 rounded-full bg-[#1b1f1d]" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
