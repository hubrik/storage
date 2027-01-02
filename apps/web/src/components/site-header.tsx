import type { Openings } from '@storage/api';
import { firstName, formatCents, isStaffRole } from '@storage/core';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { signOutCustomerAction } from '@/app/sign-in/actions';
import { Logo } from '@/components/logo';
import { NavLinks, type NavLink } from '@/components/nav-links';
import { PlanNotice } from '@/components/plan-notice';
import { Popup } from '@/components/popup';
import { ThemeSwitch } from '@/components/theme-switch';
import { TestNotice } from '@/components/test-notice';
import { currentUser } from '@/lib/auth';
import { myHomePlan } from '@/lib/home-plan';
import { myOpenings } from '@/lib/openings';

const PLAN_NOTICE = 'plan-notice';

const SHOP: NavLink = { href: '/shop', label: 'Shop', also: ['/search', '/items'] };
const TRANSFER: NavLink = {
  href: '/transfer',
  label: 'Transfer',
  also: ['/pickups', '/drop-off', '/deliveries', '/retrieve'],
};
const VISITOR: NavLink[] = [
  SHOP,
  { href: '/how-it-works', label: 'How it works' },
  { href: '/about', label: 'About us', also: ['/sustainability'] },
  { href: '/contact', label: 'Contact us' },
];
const customerLinks = (open: Openings): NavLink[] => [
  { href: '/places', label: 'My places' },
  { href: '/stuff', label: 'My stuff' },
  ...(open.storage ? [TRANSFER] : []),
  ...(open.money ? [{ href: '/money', label: 'Money', also: ['/insurance'] }] : []),
  ...(open.selling ? [SHOP] : []),
];

/** The top of every page outside the back office. What it holds depends only on who is signed in. */
export async function SiteHeader() {
  const user = await currentUser();
  const links = user?.role === 'customer' ? customerLinks(await myOpenings()) : VISITOR;
  const home = await myHomePlan();
  const offer = home?.offer && !(await cookies()).has(PLAN_NOTICE);
  return (
    <>
      <TestNotice />
      {offer && (
        <PlanNotice
          cookie={PLAN_NOTICE}
          text={`Organize your whole home, with no limits, for ${formatCents(home.plan.price_cents)} a month.`}
        />
      )}
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-5xl items-center gap-x-2 px-5 sm:gap-x-3 py-2">
          <Link href="/" className="mr-auto flex min-h-11 shrink-0 items-center">
            <Logo className="h-9 w-auto" label="STOR.IST, home page" />
          </Link>
          {/* One list: a panel under the menu button on phones, a row on wider screens. */}
          <nav aria-label="Main" className="order-last md:order-none md:mr-3">
            <Popup
              id="site-menu"
              label="Menu"
              button={
                <svg viewBox="0 0 20 20" className="size-6" aria-hidden="true">
                  <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="2" />
                </svg>
              }
              buttonClass="flex size-11 items-center justify-center rounded-lg border border-line-strong md:hidden"
              className="md:static md:flex md:w-auto md:items-center md:gap-x-3 md:border-0 md:p-0 md:shadow-none"
            >
              <NavLinks links={links} />
              <ThemeSwitch />
            </Popup>
          </nav>
          {user ? (
            <UserMenu
              name={user.profile.full_name}
              email={user.profile.email}
              team={isStaffRole(user.role)}
              plan={home && (home.plan.unlimited ? 'Unlimited' : 'Free')}
            />
          ) : (
            <Link
              href="/sign-in?next=/stuff"
              className="flex min-h-11 shrink-0 items-center rounded-xl bg-ink px-3 text-sm sm:px-4 font-semibold text-white"
            >
              Sign in
            </Link>
          )}
        </div>
      </header>
    </>
  );
}

function UserMenu({
  name,
  email,
  team,
  plan,
}: {
  name: string | null;
  email: string | null;
  team: boolean;
  /** What it is called. Null when it could not be read. */
  plan: string | null;
}) {
  const item = 'flex min-h-11 w-full items-center rounded-lg px-3 text-left hover:bg-paper';
  return (
    <Popup
      id="user-menu"
      label=", your account"
      button={initials(name || email || '')}
      buttonClass="flex size-11 shrink-0 items-center justify-center rounded-full bg-green text-sm font-bold text-white"
    >
      <div className="border-b border-line px-3 pb-3 pt-1 [overflow-wrap:anywhere]">
        {name && <p className="font-semibold">{name}</p>}
        <p className="text-sm text-muted">{email}</p>
      </div>
      <ul className="pt-2 text-sm font-semibold">
        {team && (
          <li>
            <Link href="/admin" prefetch={false} className={item}>
              Back office
            </Link>
          </li>
        )}
        <li>
          <Link href="/account" prefetch={false} className={item}>
            Account details
          </Link>
        </li>
        {!team && (
          <li>
            <Link href="/account/team" prefetch={false} className={item}>
              My team
            </Link>
          </li>
        )}
        {!team && (
          <li>
            <Link href="/account/ai" prefetch={false} className={item}>
              Connect your AI
            </Link>
          </li>
        )}
        {!team && (
          <li>
            <Link href="/places/plan" prefetch={false} className={`${item} justify-between gap-3`}>
              Your plan
              {plan && <span className="font-normal text-muted">{plan}</span>}
            </Link>
          </li>
        )}
        <li>
          <form action={signOutCustomerAction}>
            <button className={item}>Sign out</button>
          </form>
        </li>
      </ul>
    </Popup>
  );
}

/** "Maya Chen" is MC; an email or a single name gives one letter. */
function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const last = words.length > 1 ? words[words.length - 1]! : '';
  return `${firstName(name).charAt(0)}${last.charAt(0)}`.toUpperCase();
}
