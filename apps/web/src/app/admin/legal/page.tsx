import { getLegalDocument, type LegalDocument } from '@storage/api';
import Link from 'next/link';
import { requireTeam } from '@/lib/auth';
import { OFFICE_TZ } from '@storage/core';
import { PublishForm } from './form';

export const metadata = { title: 'Terms and privacy' };

function Current({ doc, href, editable }: { doc: LegalDocument; href: string; editable: boolean }) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4">
      <h2 className="font-display text-xl font-bold">{doc.title}</h2>
      <p className="text-sm text-muted">
        Version {doc.version}, published{' '}
        {new Date(doc.published_at).toLocaleDateString('en-CA', {
          dateStyle: 'long',
          timeZone: OFFICE_TZ,
        })}
        .{' '}
        <Link href={href} className="font-semibold underline">
          See it as customers do
        </Link>
      </p>
      {doc.draft && (
        <p className="rounded-xl bg-sale-tint p-3 text-sm font-semibold">
          Draft. A lawyer has to check it before you take in a real household.
        </p>
      )}
      {editable && <PublishForm key={doc.version} doc={doc} />}
    </section>
  );
}

export default async function LegalAdminPage() {
  const { supabase, role } = await requireTeam();
  const [appTerms, agreement, privacy, buyer] = await Promise.all([
    getLegalDocument(supabase, 'app_terms'),
    getLegalDocument(supabase, 'agreement'),
    getLegalDocument(supabase, 'privacy'),
    getLegalDocument(supabase, 'buyer_terms'),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl font-bold">Terms and privacy</h1>
        <p className="text-muted">
          Every version is kept, with who accepted it and when.
          {role !== 'admin' && ' Only admins can publish a new one.'}
        </p>
      </div>
      <Current doc={appTerms} href="/app-terms" editable={role === 'admin'} />
      <Current doc={agreement} href="/terms" editable={role === 'admin'} />
      <Current doc={privacy} href="/privacy" editable={role === 'admin'} />
      <Current doc={buyer} href="/buyer-terms" editable={role === 'admin'} />
    </div>
  );
}
