import Link from 'next/link';

export default function NotForSale() {
  return (
    <main className="mx-auto max-w-5xl px-5 py-16">
      <h1 className="font-display text-3xl font-bold">This is not for sale</h1>
      <p className="mt-2">It may have sold, or its owner decided to keep it.</p>
      <Link
        href="/shop"
        className="mt-6 inline-flex min-h-11 items-center font-semibold text-green underline"
      >
        See what else is for sale
      </Link>
    </main>
  );
}
