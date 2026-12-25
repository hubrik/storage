import { lookupLabel, parseLabelCode } from '@storage/api';
import { CUSTOMER_STATUS_LABELS, isStaffRole } from '@storage/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';

export const metadata: Metadata = { title: 'STOR.IST label', robots: { index: false } };

/** What a phone camera opens when it scans a label. */
export default async function LabelPage({ params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params;
  const code = parseLabelCode(raw);
  const user = await currentUser();

  if (code && user) {
    let info: Awaited<ReturnType<typeof lookupLabel>>;
    try {
      info = await lookupLabel(user.supabase, code);
    } catch (e) {
      if (e && typeof e === 'object' && 'hint' in e && e.hint === 'rate_limited') {
        return (
          <Shell>
            <h1 className="font-display text-3xl font-bold">One moment</h1>
            <p className="mt-2">
              You have looked up a lot of labels. Wait a minute and scan again.
            </p>
          </Shell>
        );
      }
      throw e;
    }
    if (isStaffRole(user.role) && info.found && info.target_type === 'item' && info.item_id) {
      redirect(`/admin/inventory/${info.item_id}`);
    }
    if (isStaffRole(user.role) && info.found) {
      return (
        <Shell>
          <h1 className="font-display text-3xl font-bold">Label {code}</h1>
          {info.bound ? (
            <p className="mt-2">
              {info.target_type} <strong>{info.location_name}</strong>
              {info.item_count != null && ` · ${info.item_count} items`}
              {info.retired && ' · this label has been replaced'}
            </p>
          ) : (
            <p className="mt-2">
              This label is blank. Scan it in the staff app to put it on a bin, shelf or item.
            </p>
          )}
          <Link href={`/admin/inventory?q=${code}`} className="mt-4 inline-block underline">
            Search inventory for this label
          </Link>
        </Shell>
      );
    }
    if (info.found && info.own_place && info.target_id && info.target_type !== 'item') {
      redirect(`/places/${info.target_id}`);
    }
    if (info.found && info.item_id) {
      return (
        <Shell>
          <h1 className="font-display text-3xl font-bold">{info.title ?? 'Your item'}</h1>
          {info.status && <p className="mt-2">{CUSTOMER_STATUS_LABELS[info.status]}</p>}
          <p className="mt-4 text-muted">
            {info.own_place
              ? 'It is in a place of your own. Open the STOR.IST app to move it or change it.'
              : 'Open the STOR.IST app to sell it or bring it home.'}
          </p>
        </Shell>
      );
    }
  }

  return (
    <Shell>
      <h1 className="font-display text-3xl font-bold">This is a STOR.IST label</h1>
      <p className="mt-2 text-muted">
        {code ? `Label ${code}. ` : ''}It belongs to something kept at STOR.IST.
      </p>
      <p className="mt-4">
        Found this item? Contact STOR.IST. If it is yours, or you are on the team,{' '}
        <Link href={`/sign-in?next=/l/${code ?? ''}`} className="underline">
          sign in
        </Link>{' '}
        to see what it is.
      </p>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto max-w-md px-5 py-16">{children}</main>;
}
