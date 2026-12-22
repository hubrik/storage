import Link from 'next/link';

export default function Sold() {
  return (
    <main className="mx-auto max-w-5xl px-5 py-16">
      <h1 className="font-display text-3xl font-bold">This one has sold</h1>
      <p className="mt-2">Someone got there first, or it is no longer for sale.</p>
      <Link href="/" className="mt-6 inline-block font-semibold text-green underline">
        See what else is for sale
      </Link>
    </main>
  );
}
