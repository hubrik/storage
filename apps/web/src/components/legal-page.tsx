import { getLegalDocument, getPrivacyEmail, type LegalKind } from '@storage/api';
import Link from 'next/link';
import { connection } from 'next/server';
import { LegalBody } from './legal-body';
import { publicClient } from '@/lib/supabase/public';
import { OFFICE_TZ } from '@storage/core';

/** The storage agreement or the privacy policy in force, for anyone to read. */
export async function LegalPage({ kind }: { kind: LegalKind }) {
  await connection();
  const db = publicClient();
  const [doc, email] = await Promise.all([getLegalDocument(db, kind), getPrivacyEmail(db)]);
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-3 px-5 py-8">
      <h1 className="font-display text-3xl font-bold">{doc.title}</h1>
      {doc.draft && (
        <p className="rounded-xl bg-sale-tint p-3 font-semibold">
          This is a draft for testing. A lawyer has not checked it.
        </p>
      )}
      <LegalBody body={doc.body} />
      {kind === 'privacy' && (
        <p className="mt-4">
          {email && (
            <>
              Questions about privacy? Write to{' '}
              <a href={`mailto:${email}`} className="font-semibold underline">
                {email}
              </a>
              .{' '}
            </>
          )}
          <Link href="/delete-account" className="font-semibold underline">
            Delete your account
          </Link>
        </p>
      )}
      <p className="mt-4 text-sm text-muted">
        Version {doc.version},{' '}
        {new Date(doc.published_at).toLocaleDateString('en-CA', {
          dateStyle: 'long',
          timeZone: OFFICE_TZ,
        })}
      </p>
    </main>
  );
}
