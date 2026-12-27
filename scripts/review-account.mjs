// Fills the account for Apple's reviewers with sample things: one area with shelves and bins, inside
// the free plan. Signs in as that account and does only what a customer can do. Changes nothing when
// there is something in it already.
//
//   REVIEW_CODE=<six digits> node scripts/review-account.mjs <supabase-url> <publishable-key>
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const EMAIL = 'review@stor.ist';
const [url, key] = process.argv.slice(2);
const code = process.env.REVIEW_CODE;
if (!url || !key || !/^\d{6}$/.test(code ?? '')) {
  console.error(
    'Usage: REVIEW_CODE=<six digits> node scripts/review-account.mjs <supabase-url> <publishable-key>',
  );
  process.exit(2);
}
const api = url.replace(/\/$/, '');

let token;
async function call(path, body, { method = 'POST', type = 'application/json', headers = {} } = {}) {
  const res = await fetch(`${api}${path}`, {
    method,
    headers: {
      apikey: key,
      'Content-Type': type,
      ...(token && { Authorization: `Bearer ${token}` }),
      ...headers,
    },
    body: body === undefined || Buffer.isBuffer(body) ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path} answered ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
const rpc = (name, args = {}) => call(`/rest/v1/rpc/${name}`, args);
const read = (path) => call(`/rest/v1/${path}`, undefined, { method: 'GET' });

const session = await call('/auth/v1/token?grant_type=password', { email: EMAIL, password: code });
token = session.access_token;
const me = session.user.id;

// The name is what our team sees when a reviewer books something.
await call(
  `/rest/v1/profiles?id=eq.${me}`,
  { full_name: 'Apple review (test)' },
  { method: 'PATCH', headers: { Prefer: 'return=minimal' } },
);
await rpc('finish_onboarding');
const [agreement] = await read(
  'legal_documents?kind=eq.agreement&select=version&order=version.desc&limit=1',
);
if (agreement) await rpc('accept_agreement', { p_version: agreement.version });

if ((await rpc('own_places', { p_owner_id: me })).length > 0) {
  console.log('The account has places already. Nothing added.');
  process.exit(0);
}

async function place(kind, name, parent) {
  const id = randomUUID();
  await rpc('add_own_place', { p_id: id, p_kind: kind, p_name: name, p_parent_id: parent });
  return id;
}
const home = await place('site', 'Home');
const garage = await place('locker', 'Garage', home);
const shelf = await place('shelf', 'Tall shelf', garage);
const corner = await place('spot', 'Bike corner', garage);
const bins = [];
for (const name of ['Camping', 'Climbing', 'Letters and art', 'Books'])
  bins.push(await place('bin', name, shelf));
const [camping, climbing, papers, books] = bins;

// A shelf, a bin or a corner needs a label before things can go in it.
const sheet = await rpc('make_own_labels', { p_count: 10 });
const labels = await read(`labels?batch_id=eq.${sheet}&select=code`);
const label = (type, id) =>
  rpc('label_own', { p_code: labels.pop().code, p_target_type: type, p_target_id: id });
await label('shelf', shelf);
await label('spot', corner);
for (const id of bins) await label('bin', id);

const things = [
  [camping, 'Canvas tent', 'large', 18000, 'tent'],
  [camping, 'Camp stove', 'small', 4500],
  [climbing, 'Climbing rope', 'medium', 7000, 'rope'],
  [papers, 'Letters from Mom', 'small', 0, 'letters'],
  [papers, 'Drawings', 'small', 0, 'drawings'],
  [books, 'Box of books', 'medium', 6000, 'books'],
  [corner, 'Child’s bike', 'large', 9000, 'bike'],
  [corner, 'Vintage skis', 'large', 24000, 'skis'],
  [corner, 'Acoustic guitar', 'large', 42000, 'guitar'],
  [corner, 'Armchair', 'large', 32000, 'chair'],
].map(([at, title, size, estimate, photo]) => ({
  id: randomUUID(),
  at,
  title,
  size,
  estimate,
  photo,
}));
for (const at of [...bins, corner])
  await rpc('add_own_things', {
    p_location_id: at,
    p_things: things
      .filter((t) => t.at === at)
      .map(({ id, title, size, estimate }) => ({ id, title, size, estimate })),
  });

for (const { id, photo } of things.filter((t) => t.photo)) {
  const photoId = randomUUID();
  const path = `${id}/${photoId}.jpg`;
  await call(
    `/storage/v1/object/item-photos/${path}`,
    readFileSync(new URL(`./review-photos/${photo}.jpg`, import.meta.url)),
    { type: 'image/jpeg' },
  );
  await call(
    '/rest/v1/item_photos',
    { id: photoId, item_id: id, storage_path: path, kind: 'customer_pre' },
    { headers: { Prefer: 'return=minimal' } },
  );
}

// Things in no bin have a label of their own.
for (const t of things.filter((t) => t.at === corner)) await label('item', t.id);

await rpc('save_shelf', {
  p_shelf_id: shelf,
  p_levels: 2,
  p_slots: 2,
  p_bins: bins.map((id, i) => ({ id, level: 2 - Math.floor(i / 2), slot: 1 + (i % 2) })),
});
await rpc('save_map', {
  p_room_id: garage,
  p_width: 240,
  p_depth: 264,
  p_door: 'bottom',
  p_cutouts: [],
  p_places: [
    { id: shelf, x: 0, y: 30, width: 52, depth: 140 },
    { id: corner, x: 150, y: 150, width: 84, depth: 90 },
  ],
});
console.log(`Added ${things.length} things in one area.`);
