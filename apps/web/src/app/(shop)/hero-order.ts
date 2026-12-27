const HERO_PICTURES = [
  'chair',
  'childhood',
  'fishing',
  'guitar',
  'hiking',
  'kitchen',
  'music',
  'quilt',
  'sports',
  'tools',
  'winter',
] as const;
export type HeroPicture = (typeof HERO_PICTURES)[number];

/** Every picture once, in a new order. Decided on the server, so that the first one comes with the page. */
export function shuffledPictures(): HeroPicture[] {
  return HERO_PICTURES.map((name) => ({ name, at: Math.random() }))
    .sort((a, b) => a.at - b.at)
    .map(({ name }) => name);
}
