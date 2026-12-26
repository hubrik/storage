import Link from 'next/link';
import { IPhone } from '@/app/(shop)/iphone';
import { AppQrCode } from '@/components/app-qr-code';
import { appNote, mainButton, secondButton } from '@/components/get-app-button';

/** What someone sees while they have no things here, which is also where a new account starts. */
export function StartInTheApp() {
  return (
    <section
      aria-labelledby="start"
      className="mt-6 grid gap-x-10 overflow-hidden rounded-xl border border-line bg-white px-6 pt-8 md:grid-cols-[1fr_19rem] md:px-10 md:pt-10"
    >
      <div className="pb-10 md:self-center">
        <p className="text-muted">Nothing here yet.</p>
        <h2 id="start" className="mt-2 font-display text-3xl font-bold">
          Start with one room, in the app
        </h2>
        <p className="mt-4 max-w-md text-lg">
          Take a photo of each thing you keep there, and the app remembers what you have and where
          it is. Or book a pickup, and we collect what you don’t need every day.
        </p>
        {/* A computer shows a code to scan. A phone cannot scan its own screen, so it gets a button. */}
        <div className="mt-6 hidden items-center gap-5 md:pointer-fine:flex">
          <AppQrCode className="size-36 shrink-0" />
          <p className="max-w-56 text-lg font-medium">
            Scan this with your phone’s camera to get the app.
          </p>
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          {/* Not a Link: the address sends each kind of phone somewhere else. */}
          <a href="/app" className={`${mainButton} md:pointer-fine:hidden`}>
            Get the App
          </a>
          <Link href="/pickups" className={secondButton}>
            Book a pickup
          </Link>
        </div>
        <p className="mt-5 max-w-md text-muted">{appNote()}</p>
      </div>
      {/* The top of the phone: the rest is cut off by the edge of the card. */}
      <div className="h-72 md:h-[26rem]">
        <IPhone />
      </div>
    </section>
  );
}
