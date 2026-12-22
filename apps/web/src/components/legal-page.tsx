import { getLegalDocument, getPrivacyEmail, type LegalKind } from '@storage/api';
import { legalBlocks } from '@storage/core';
import Link from 'next/link';
import { connection } from 'next/server';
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
      {legalBlocks(doc.body).map((b, i) =>
        b.kind === 'heading' ? (
          <h2 key={i} className="mt-4 font-display text-xl font-bold">
            {b.text}
          </h2>
        ) : b.kind === 'point' ? (
          <p key={i} className="relative pl-5 before:absolute before:left-1 before:content-['•']">
            {b.text}
          </p>
        ) : (
          <p key={i}>{b.text}</p>
        ),
      )}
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
