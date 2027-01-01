'use client';
import type { FoundHost } from '@storage/api';
import { hoursLines, quoteLine, ratingLine, searchHosts } from '@storage/core';
import Link from 'next/link';
import { useState } from 'react';
import { control } from '@/components/action-form';

/** Who has room, with a box to search by part of town or name. */
export function HostList({
  hosts,
  bins,
  large,
}: {
  hosts: FoundHost[];
  bins: number;
  large: number;
}) {
  const [words, setWords] = useState('');
  const shown = searchHosts(hosts, words);
  return (
    <>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Part of town or name
        <input
          type="search"
          value={words}
          onChange={(e) => setWords(e.target.value)}
          className={`${control} text-base`}
        />
      </label>
      {shown.length === 0 && <p className="text-muted">Nobody here matches that.</p>}
      <ul className="flex flex-col gap-3">
        {shown.map((h) => (
          <li key={h.id}>
            <Link
              href={`/transfer/host/find?${new URLSearchParams({ bins: String(bins), large: String(large), host: h.id })}`}
              className="flex flex-col gap-1 rounded-xl border border-line bg-white px-4 py-3 hover:border-ink"
            >
              <span className="font-semibold">
                {h.host}, {h.area}
              </span>{' '}
              <span>{quoteLine(h, bins, large)}</span>{' '}
              {ratingLine(h.rating) && <span className="text-sm">{ratingLine(h.rating)}</span>}{' '}
              <span className="text-sm text-muted">
                {h.intro} Open {hoursLines(h.opening).join(', ')}.
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
