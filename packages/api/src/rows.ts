// Reading more rows than the API returns at a time. Used inside this package only.
import { ActionError } from './pickups';

const PAGE = 500;

/** Every row of a query, or the first `most`. The API returns at most 1,000 at a time. */
export async function everyRow(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{
    data: unknown[] | null;
    error: { message: string; code?: string; hint?: string | null } | null;
  }>,
  most = Infinity,
): Promise<unknown[]> {
  const rows: unknown[] = [];
  for (;;) {
    const size = Math.min(PAGE, most - rows.length);
    const { data, error } = await page(rows.length, rows.length + size - 1);
    if (error) throw new ActionError(error.message, error.code, error.hint ?? undefined);
    rows.push(...(data ?? []));
    if ((data ?? []).length < size || rows.length >= most) return rows;
  }
}
