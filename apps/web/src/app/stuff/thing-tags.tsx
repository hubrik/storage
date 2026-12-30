'use client';
// What someone means to do with a thing. Each tap is saved.
import { TAGS_HINT } from '@storage/api';
import { TAG_LABELS, THING_TAGS, type ThingTag } from '@storage/core';
import { useOptimistic, useState, useTransition } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { tagThing } from './actions';

export function ThingTags({ id, tags }: { id: string; tags: ThingTag[] }) {
  const [shown, toggle] = useOptimistic(tags, (now, tag: ThingTag) =>
    now.includes(tag) ? now.filter((t) => t !== tag) : [...now, tag],
  );
  const [problem, setProblem] = useState<ActionResult>(null);
  const [, start] = useTransition();
  return (
    <section aria-labelledby="tags" className="rounded-xl border border-line bg-white p-5">
      <h2 id="tags" className="font-display text-xl font-bold">
        Tags
      </h2>
      <p className="mt-1 mb-4 text-sm text-muted">{TAGS_HINT}</p>
      <div role="group" aria-labelledby="tags" className="flex flex-wrap gap-2">
        {THING_TAGS.map((tag) => {
          const on = shown.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={on}
              onClick={() =>
                start(async () => {
                  toggle(tag);
                  const result = await tagThing(id, tag, !on);
                  setProblem(result?.ok ? null : result);
                })
              }
              className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${on ? 'border-ink bg-ink text-white' : 'border-field bg-white'}`}
            >
              {TAG_LABELS[tag]}
            </button>
          );
        })}
      </div>
      <FormMessage state={problem} />
    </section>
  );
}
