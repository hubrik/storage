import { ROLE_LABELS } from '@storage/core';
import { requireTeam } from '@/lib/auth';

export const metadata = { title: 'Back office' };

export default async function AdminHome() {
  const { role } = await requireTeam();
  return (
    <>
      <h1 className="font-display text-3xl font-bold">Back office</h1>
      <p className="mt-2 text-muted">You are signed in with the {ROLE_LABELS[role]} role.</p>
    </>
  );
}
