// Which category and kind a thing belongs to, asked for in the same way wherever Claude is asked.
import type { adminClient } from './auth.ts';

export type Shelves = { slug: string; name: string; kinds: { slug: string; name: string }[] }[];
export type Place = { category: string; kind: string | null };

/** Every category with its kinds, in the order they are shown. */
export async function readShelves(db: ReturnType<typeof adminClient>): Promise<Shelves> {
  const [categories, kinds] = await Promise.all([
    db.from('categories').select('slug, name').order('position'),
    db.from('category_kinds').select('slug, name, category').order('position'),
  ]);
  if (categories.error) throw new Error(categories.error.message);
  if (kinds.error) throw new Error(kinds.error.message);
  return categories.data.map((c) => ({
    ...c,
    kinds: kinds.data
      .filter((k) => k.category === c.slug)
      .map((k) => ({ slug: k.slug, name: k.name })),
  }));
}

/** The list as Claude reads it: ids, with what each is called. */
export const shelvesText = (shelves: Shelves) =>
  shelves
    .map(
      (c) =>
        `${c.slug} (${c.name}): ${c.kinds.map((k) => `${k.slug} (${k.name})`).join(', ') || 'no kinds'}`,
    )
    .join('\n');

export const SORT_RULES = `- Sort by what the thing is for, not what it is made of. Shoes, clothes, helmets and bags made for one sport go with that sport: climbing shoes are outdoors and climbing, football boots are outdoors and team-sports, bike shoes are bikes and bike-shoes. Everyday shoes and bags are clothing.
- papers is for what is kept for its memories or its information: loose photos, letters, school work, certificates, files. Books to read are media.
- other is for things you recognise that fit nowhere else. It is never the answer because you cannot tell what something is.
- A kind always belongs to its category. When no kind fits, leave the kind out and give the category alone.`;

/** Only what is on our lists; a kind from another category is left out. */
export function readPlace(
  shelves: Shelves,
  found: { category?: string | null; kind?: string | null },
): Place | null {
  const category = shelves.find((c) => c.slug === found.category?.trim());
  if (!category) return null;
  const kind = category.kinds.find((k) => k.slug === found.kind?.trim());
  return { category: category.slug, kind: kind?.slug ?? null };
}
