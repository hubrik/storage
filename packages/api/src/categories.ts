// The categories things are sorted in, each with its kinds.
import { z } from 'zod';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

const kindSchema = z.object({ slug: z.string(), name: z.string() });
export const categorySchema = z.object({
  slug: z.string(),
  name: z.string(),
  /** What sorts of things are in it, such as Climbing and Camping. */
  kinds: z.array(kindSchema),
});
export type Category = z.infer<typeof categorySchema>;

export async function listCategories(db: StorageClient): Promise<Category[]> {
  const { data, error } = await db
    .from('categories')
    .select('slug, name, kinds:category_kinds(slug, name)')
    .order('position')
    .order('position', { referencedTable: 'category_kinds' });
  if (error) throw new ActionError(error.message, error.code);
  return z.array(categorySchema).parse(data);
}

/** "Camping, water and sports · Climbing". Undefined without a category. */
export function categoryName(
  categories: Category[],
  category: string | null | undefined,
  kind?: string | null,
): string | undefined {
  const found = categories.find((c) => c.slug === category);
  const part = found?.kinds.find((k) => k.slug === kind)?.name;
  return found && part ? `${found.name} · ${part}` : found?.name;
}
