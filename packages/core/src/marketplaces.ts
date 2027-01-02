// Selling a thing yourself on another site: what to paste there. The person posts it on their own account.
import { conditionInfo, type ItemCondition } from './condition';

/** A site, from the `marketplaces` table. */
export type Marketplace = {
  slug: string;
  name: string;
  /** Where something new is posted. Null for a site whose name is typed. */
  post_url: string | null;
  title_max: number | null;
  description_max: number | null;
  photos_max: number | null;
  /** False: the first line of the description is the title. */
  has_title: boolean;
  tip: string | null;
};

export type ThingToPost = {
  title: string | null;
  description: string | null;
  brand: string | null;
  model: string | null;
  color: string | null;
  condition: ItemCondition | null;
  condition_note: string | null;
};

/** Cut at the end of a word. */
export function shorten(text: string, max: number | null): string {
  if (max === null || text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  const end = cut.search(/\s+\S*$/);
  return (end > max / 2 ? cut.slice(0, end) : text.slice(0, max)).trimEnd();
}

/**
 * The title and the description to paste. Never the lowest price, what it cost to replace or where it is
 * kept: those are nobody's business. The brand and model go in front when the name leaves them out.
 */
export function wordsToPost(
  thing: ThingToPost,
  site: Pick<Marketplace, 'title_max' | 'description_max' | 'has_title'>,
): { title: string | null; description: string } {
  const name = thing.title?.trim() || '';
  const has = (part: string) => name.toLowerCase().includes(part.toLowerCase());
  const make = [thing.brand, thing.model]
    .map((p) => p?.trim() ?? '')
    .filter((p) => p !== '' && !has(p));
  const title = shorten([...make, name].filter(Boolean).join(' '), site.title_max);
  const facts = [
    thing.brand?.trim() && `Brand: ${thing.brand.trim()}`,
    thing.model?.trim() && `Model: ${thing.model.trim()}`,
    thing.color?.trim() && `Colour: ${thing.color.trim()}`,
    thing.condition && `Condition: ${conditionInfo(thing.condition).label}`,
    thing.condition_note?.trim() && `Marks and faults: ${thing.condition_note.trim()}`,
  ].filter(Boolean);
  // What is wrong with it has to stay when it is too long, so the notes are what gets shorter.
  const end = facts.join('\n');
  const start = site.has_title ? '' : title;
  const used = [start, end].filter(Boolean).reduce((n, part) => n + part.length + 2, 0);
  const notes = shorten(
    thing.description?.trim() ?? '',
    site.description_max === null ? null : Math.max(0, site.description_max - used),
  );
  return {
    title: site.has_title ? title : null,
    description: shorten([start, notes, end].filter(Boolean).join('\n\n'), site.description_max),
  };
}

/** The words for any site at once: nothing is cut. What a site does differently is in `siteNotes`. */
export const wordsForAnySite = (thing: ThingToPost): { title: string; description: string } => {
  const words = wordsToPost(thing, { title_max: null, description_max: null, has_title: true });
  return { title: words.title ?? '', description: words.description };
};

/** What to know when pasting those words there. Empty when everything fits. */
export function siteNotes(
  site: Pick<Marketplace, 'title_max' | 'description_max' | 'photos_max' | 'has_title'>,
  words: { title: string; description: string },
  photos: number,
): string {
  const { title, description } = words;
  const text = [site.has_title ? '' : title, description].filter(Boolean).join('\n\n');
  return [
    !site.has_title && 'It has no title, so paste the title above the description.',
    site.has_title &&
      site.title_max !== null &&
      title.length > site.title_max &&
      `Shorten the title: it takes ${site.title_max} characters.`,
    site.description_max !== null &&
      text.length > site.description_max &&
      `Shorten the description: it takes ${site.description_max} characters.`,
    site.photos_max !== null && photos > site.photos_max && `It takes ${site.photos_max} photos.`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** What to ask: their own price, or else what we think it sells for. */
export const priceToPost = (t: { list_price: number | null; estimated_value: number | null }) =>
  t.list_price ?? (t.estimated_value || null);
