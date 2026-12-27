import { ROLE_LABELS } from '@storage/core';
import { Inter, Space_Grotesk } from 'next/font/google';
import Link from 'next/link';
import { Logo } from '@/components/logo';
import { requireTeam } from '@/lib/auth';
import { signOutAction } from '../sign-in/actions';
import { MenuDrawer } from './menu-drawer';
import { AdminNav } from './nav';

const inter = Inter({ variable: '--font-inter', subsets: ['latin'] });
const spaceGrotesk = Space_Grotesk({
  variable: '--font-space-grotesk',
  subsets: ['latin'],
  weight: ['500', '700'],
});

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { profile, role } = await requireTeam();
  const name = profile.full_name ?? profile.email;
  const home = (
    <Link href="/admin" className="flex flex-col gap-1 font-display text-sm font-bold">
      <Logo className="h-9 w-auto self-start" /> Back office
    </Link>
  );
  const menu = (
    <>
      <AdminNav isAdmin={role === 'admin'} />
      <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-2.5 text-sm">
        <p className="min-w-0 break-words">
          {role === 'admin' ? (
            <Link href={`/admin/staff/${profile.id}`} className="underline">
              {name}
            </Link>
          ) : (
            name
          )}
          <span className="block text-muted">{ROLE_LABELS[role]}</span>
          <Link href="/sign-in/second-step" className="block py-1 text-xs underline">
            Second sign-in step
          </Link>
        </p>
        <form action={signOutAction} className="shrink-0">
          <button type="submit" className="min-h-10 rounded-lg border border-line-strong px-3">
            Sign out
          </button>
        </form>
      </div>
    </>
  );
  return (
    <div
      data-light-only
      className={`${inter.variable} ${spaceGrotesk.variable} min-h-screen lg:flex`}
    >
      <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col border-r border-line bg-white lg:flex">
        <div className="border-b border-line px-4 py-3">{home}</div>
        {menu}
      </aside>
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-white px-5 py-3 lg:hidden">
        {home}
        <MenuDrawer>{menu}</MenuDrawer>
      </header>
      <div className="min-w-0 flex-1">
        <main className="mx-auto max-w-6xl px-5 py-8">{children}</main>
      </div>
    </div>
  );
}
