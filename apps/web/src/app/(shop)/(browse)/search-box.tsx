'use client';
import { readShopFilters, shopSearchPath } from '@storage/core';
import { useRouter, useSearchParams } from 'next/navigation';

/** Search from any page of the shop. Works as a plain form too, before the page has loaded. */
export function SearchBox({ words = '' }: { words?: string }) {
  const router = useRouter();
  return (
    <search className="w-full">
      <form
        action="/search"
        method="get"
        onSubmit={(e) => {
          e.preventDefault();
          const q = new FormData(e.currentTarget).get('q');
          router.push(shopSearchPath(readShopFilters({ q: String(q ?? '') })));
        }}
        className="flex gap-2"
      >
        <label htmlFor="shop-search" className="sr-only">
          Search the shop
        </label>
        <input
          key={words}
          id="shop-search"
          type="search"
          name="q"
          defaultValue={words}
          maxLength={100}
          placeholder="Search the shop"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="search"
          className="min-h-12 w-full min-w-0 rounded-lg border bg-white px-4 text-base"
        />
        <button
          type="submit"
          className="min-h-12 shrink-0 rounded-lg bg-ink px-5 font-semibold text-white"
        >
          Search
        </button>
      </form>
    </search>
  );
}

/** The same box, holding the words of the search on the page. */
export function SearchBoxWithWords() {
  return <SearchBox words={useSearchParams().get('q') ?? ''} />;
}
