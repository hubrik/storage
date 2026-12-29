import { legalBlocks, legalSpans } from '@storage/core';

/** One of our legal texts, as an admin published it. */
export function LegalBody({ body }: { body: string }) {
  return legalBlocks(body).map((b, i) =>
    b.kind === 'heading' ? (
      <h2 key={i} className="mt-4 font-display text-xl font-bold">
        {b.text}
      </h2>
    ) : b.kind === 'point' ? (
      <p key={i} className="relative pl-5 before:absolute before:left-1 before:content-['•']">
        <Words text={b.text} />
      </p>
    ) : (
      <p key={i}>
        <Words text={b.text} />
      </p>
    ),
  );
}

function Words({ text }: { text: string }) {
  return legalSpans(text).map((s, i) =>
    s.href ? (
      <a key={i} href={s.href} className="font-semibold underline">
        {s.text}
      </a>
    ) : s.bold ? (
      <strong key={i}>{s.text}</strong>
    ) : (
      s.text
    ),
  );
}
