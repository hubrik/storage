'use client';
import type { Category } from '@storage/api';
import { useState } from 'react';
import { control } from './action-form';

/** Category, and once that is picked, which kind within it. As `category` and `kind` in a form. */
export function CategorySelects({
  categories,
  category,
  kind,
  onChange,
}: {
  categories: Category[];
  category: string;
  kind: string;
  onChange: (next: { category: string; kind: string }) => void;
}) {
  const kinds = categories.find((c) => c.slug === category)?.kinds ?? [];
  return (
    <>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Category
        <select
          name="category"
          value={category}
          onChange={(e) => onChange({ category: e.target.value, kind: '' })}
          className={control}
        >
          <option value="">Not chosen yet</option>
          {categories.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {kinds.length > 0 && (
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Kind
          <select
            name="kind"
            value={kind}
            onChange={(e) => onChange({ category, kind: e.target.value })}
            className={control}
          >
            <option value="">Not chosen yet</option>
            {kinds.map((k) => (
              <option key={k.slug} value={k.slug}>
                {k.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}

/** The same in a form that reads its own fields. */
export function CategoryFields({
  categories,
  ...start
}: {
  categories: Category[];
  category: string | null;
  kind: string | null;
}) {
  const [now, setNow] = useState({ category: start.category ?? '', kind: start.kind ?? '' });
  return <CategorySelects categories={categories} {...now} onChange={setNow} />;
}
