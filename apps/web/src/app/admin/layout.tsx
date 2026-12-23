import { ROLE_LABELS } from '@storage/core';
import Link from 'next/link';
import { Logo } from '@/components/logo';
import { requireTeam } from '@/lib/auth';
import { signOutAction } from '../sign-in/actions';
import { AdminNav } from './nav';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { profile, role } = await requireTeam();
  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between border-b border-line bg-white px-5 py-3">
        <Link href="/admin" className="flex items-center gap-3 font-display font-bold">
          <Logo className="h-6 w-auto" /> Back office
        </Link>
        <div className="flex items-center gap-4 text-sm">
          <span>
            {role === 'admin' ? (
              <Link href={`/admin/staff/${profile.id}`} className="underline">
                {profile.full_name ?? profile.email}
              </Link>
            ) : (
              (profile.full_name ?? profile.email)
            )}{' '}
            · <span className="text-muted">{ROLE_LABELS[role]}</span>
          </span>
          <form action={signOutAction}>
            <button type="submit" className="min-h-10 rounded-lg border border-line-strong px-3">
              Sign out
            </button>
          </form>
        </div>
      </header>
      <AdminNav isAdmin={role === 'admin'} />
      <main className="mx-auto max-w-6xl px-5 py-8">{children}</main>
    </div>
  );
}
