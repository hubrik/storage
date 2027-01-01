import { getPickupPrice, listSites, pickupPriceLine, type StorageClient } from '@storage/api';
import Image from 'next/image';
import Link from 'next/link';
import { IPhone } from '@/app/(shop)/iphone';
import { AppQrCode } from '@/components/app-qr-code';
import { appNote, mainButton } from '@/components/get-app-button';
import van from './pictures/pickup-van.webp';
import { TwoWays } from './two-ways';

const PICKUP_STEPS = [
  { name: 'Pick a day', text: 'Give us your address and a rough count of what there is.' },
  {
    name: 'We come to your door',
    text: 'We photograph and label each thing, and you confirm the count.',
  },
  {
    name: 'We store it, you see it',
    text: 'Everything shows up here in My stuff, with its photo. Collect it or sell it when you like.',
  },
];

const heading = 'font-display text-3xl font-bold';

/** What a pickup costs. Places can differ, so with more than one the booking page says it. */
async function priceOfPickup(db: StorageClient): Promise<string | null> {
  const sites = (await listSites(db)).filter((s) => s.pickup_weekdays.length > 0);
  const [site] = sites;
  return site && sites.length === 1 ? pickupPriceLine(await getPickupPrice(db, site.id)) : null;
}

/** What someone sees while they have no things here, which is also where a new account starts. */
export async function WaysToStart({
  db,
  storage,
}: {
  db: StorageClient;
  /** A pickup is one of the ways. */
  storage: boolean;
}) {
  // The page is still useful without the price: it is on the booking page too.
  const price = storage ? await priceOfPickup(db).catch(() => null) : null;
  return (
    <section aria-labelledby="start" className="mt-6">
      <h2 id="start" className="text-lg text-muted">
        Nothing here yet. How would you like to start?
      </h2>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-10 gap-y-5 rounded-xl border border-green bg-green-tint p-6 md:px-10 md:py-8">
        <div className="max-w-xl">
          <h3 className={heading}>Add your first things here</h3>
          <p className="mt-3 text-lg">
            Start with one room. Add a photo or a name of each thing, and say where it is.
          </p>
        </div>
        <Link href="/stuff/add" className={mainButton}>
          Add things
        </Link>
      </div>
      <p className="mt-8 text-lg text-muted">Or start another way.</p>
      <TwoWays
        app={
          <div className="grid gap-x-10 px-6 pt-8 md:grid-cols-[1fr_19rem] md:px-10 md:pt-10">
            <div className="pb-10 md:self-center">
              <h3 className={heading}>Start with one room, in the app</h3>
              <p className="mt-4 max-w-md text-lg">
                Take a photo of each thing you keep there, and the app remembers what you have and
                where it is.
              </p>
              {/* A computer shows a code to scan. A phone cannot scan its own screen, so it gets a button. */}
              <div className="mt-6 hidden items-center gap-5 md:pointer-fine:flex">
                <AppQrCode className="size-36 shrink-0" />
                <p className="max-w-56 text-lg font-medium text-balance">
                  Scan this with your phone’s camera to get the app.
                </p>
              </div>
              {/* Not a Link: the address sends each kind of phone somewhere else. */}
              <a href="/app" className={`${mainButton} mt-6 md:pointer-fine:hidden`}>
                Get the App
              </a>
              <p className="mt-5 max-w-md text-muted">{appNote()}</p>
            </div>
            {/* The top of the phone: the rest is cut off by the edge of the card. */}
            <div className="h-72 md:h-[26rem]">
              <IPhone />
            </div>
          </div>
        }
        pickup={
          storage && (
            <div className="grid lg:grid-cols-2">
              <div className="px-6 py-8 md:px-10 md:py-10 lg:self-center">
                <h3 className={heading}>We come and get it</h3>
                <ol className="mt-5 space-y-4">
                  {PICKUP_STEPS.map(({ name, text }, i) => (
                    <li key={name} className="flex gap-4">
                      <span
                        aria-hidden="true"
                        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-green-tint font-semibold"
                      >
                        {i + 1}
                      </span>
                      <div>
                        <p className="text-lg font-medium">{name}</p>
                        <p>{text}</p>
                      </div>
                    </li>
                  ))}
                </ol>
                <Link href="/pickups" className={`${mainButton} mt-7`}>
                  Book a pickup
                </Link>
                {price && <p className="mt-5 max-w-md text-muted">{price}</p>}
              </div>
              <Image
                src={van}
                alt="Two people in STOR.IST shirts load storage bins into a green STOR.IST van outside a house"
                sizes="(min-width: 64rem) 31rem, 100vw"
                className="aspect-square w-full object-cover md:aspect-3/2 lg:aspect-auto lg:h-full"
              />
            </div>
          )
        }
      />
    </section>
  );
}
