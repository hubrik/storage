import {
  getHostStorage,
  getMyTransfers,
  hostStorageLine,
  whoseTitle,
  type Transfers,
} from '@storage/api';
import Link from 'next/link';
import { WhoseThings } from '@/components/whose-things';
import { requireSignedIn } from '@/lib/auth';
import { requireOpen } from '@/lib/openings';
import { loadWhose, withOf } from '@/lib/whose';

// The same drawings as in the app.
const ICONS = {
  truck:
    'M3 7h11v9H3z M14 10h4l3 3v3h-7z M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  bring: 'M5 11v9h14v-9 M12 3v11 M8 10l4 4 4-4',
  home: 'M3 11l9-7 9 7 M5 10v10h14V10',
  take: 'M5 11v9h14v-9 M12 14V3 M8 7l4-4 4 4',
  next: 'M9 6l6 6-6 6',
};

function Icon({ name, className }: { name: keyof typeof ICONS; className: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

/** The two ways things go to our storage, the two ways they come back, and what is booked. The same as in the app. */
export default async function TransferPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, profile, customer } = await requireSignedIn('/transfer');
  await requireOpen('storage');
  if (!customer) return null;
  const whose = await loadWhose(supabase, profile.id, (await searchParams).of);
  const { current, ownerId, of } = whose;
  // The four choices work without it, so nothing is said when it does not load.
  const [booked, hosted] = await Promise.all([
    getMyTransfers(supabase, ownerId).catch((): Transfers => ({})),
    getHostStorage(supabase).catch(() => null),
  ]);
  const door = current.name ? 'their' : 'your';

  return (
    <div className="max-w-2xl">
      <h1 className="font-display text-3xl font-bold">
        {current.name ? whoseTitle(current, 'transfers') : 'Transfer'}
      </h1>
      <WhoseThings href="/transfer" whose={whose} />
      <Group title="Put in storage">
        <Choice
          icon="truck"
          label="Pick up"
          about={`We come to ${door} door and take things to storage`}
          booked={booked.pickup}
          href={withOf('/pickups', of)}
        />
        <Choice
          icon="bring"
          label="Drop off"
          about="You bring things to our storage"
          booked={booked.dropOff}
          href={withOf('/drop-off', of)}
        />
      </Group>
      <Group title="Retrieve from storage">
        <Choice
          icon="home"
          label="Deliver"
          about={`We bring a bin from storage to ${door} door`}
          booked={booked.delivery}
          href={withOf('/deliveries', of)}
        />
        <Choice
          icon="take"
          label="Retrieve"
          about="You collect things from our storage"
          booked={booked.retrieve}
          href={withOf('/retrieve', of)}
        />
      </Group>
      {!current.name && hosted && (hosted.can_find || hosted.stays.length > 0) && (
        <Group title="At a host">
          <Choice
            icon="home"
            label="Store with a host"
            about={hostStorageLine(hosted)}
            href="/transfer/host"
          />
        </Group>
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="font-display text-xl font-bold">{title}</h2>
      <ul className="mt-3 flex flex-col gap-3">{children}</ul>
    </section>
  );
}

function Choice({
  icon,
  label,
  about,
  booked,
  href,
}: {
  icon: keyof typeof ICONS;
  label: string;
  about: string;
  /** When it is booked for. */
  booked?: string;
  href: string;
}) {
  return (
    <li>
      <Link
        href={href}
        prefetch={false}
        className="flex min-h-16 items-center gap-4 rounded-xl border border-line bg-white px-4 py-3 hover:border-ink"
      >
        <Icon name={icon} className="size-6 text-green" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{label}</span>{' '}
          <span className="block text-sm text-muted">
            {booked ? `Booked for ${booked}` : about}
          </span>
        </span>
        <Icon name="next" className="size-5 text-muted" />
      </Link>
    </li>
  );
}
