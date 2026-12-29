// Stands in for our server while the watch app is tested in the simulator: one home that changes when
// things move. The real answers are checked in packages/api/integration/watch.int.test.ts.
//
//   node stand-in.mjs     (port 55396)
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const PORT = 55396;
const photo = readFileSync(new URL('../../../scripts/review-photos/tent.jpg', import.meta.url));

const place = (id, parent_id, kind, name) => ({
  ...{ id, parent_id, kind, name, floor: null, whose: null },
  can_put: true,
});
const places = [
  place('home', null, 'site', 'Home'),
  place('garage', 'home', 'locker', 'Garage'),
  place('crawl', 'home', 'locker', 'Crawlspace'),
  place('shelf', 'garage', 'shelf', 'Left shelf'),
  place('bin1', 'crawl', 'bin', 'Bin 1'),
  place('bin2', 'crawl', 'bin', 'Bin 2'),
  place('bin3', 'shelf', 'bin', 'Bin 3'),
  place('bin10', 'shelf', 'bin', 'Bin 10'),
];
const START = {
  Tent: 'bin3',
  'Camping stove': 'bin3',
  'Sleeping bags': 'bin3',
  'Winter boots': 'bin1',
  'Christmas lights': 'bin2',
  'Fishing rod': 'garage',
  Skis: 'garage',
};
// Signed in with the token "two", someone has a second address.
const cabin = [
  place('cabin', null, 'site', 'Cabin'),
  place('loft', 'cabin', 'locker', 'Loft'),
  place('bin20', 'loft', 'bin', 'Bin 20'),
];
let two = false;
const all = () => (two ? [...places, ...cabin] : places);

let things;
const reset = () => {
  things = Object.entries(START).map(([name, at]) => ({ id: name, name, at, back: null }));
};
reset();

const isRoom = (id) => ['home', 'garage', 'crawl', 'cabin', 'loft'].includes(id);
const nameOf = (id) => all().find((p) => p.id === id)?.name;
const answers = {
  '/auth/v1/verify': ({ token_hash }) => {
    two = token_hash === 'two';
    reset();
    return { access_token: 'a', refresh_token: 'r', expires_in: 3600, user: { id: 'maya' } };
  },
  '/rest/v1/rpc/watch_home': () => ({
    places: all(),
    things: [
      ...things.map((t) => ({
        ...{ id: t.id, name: t.name, with_us: false, place_id: t.at, place: nameOf(t.at) },
        ...{ can_move: true, too_big: t.name === 'Skis', out_to: t.at === 'home' ? null : 'home' },
        ...{ back_to: t.back, photo: t.name === 'Tent' ? 'tent.jpg' : null },
      })),
      {
        ...{ id: 'piano', name: 'Piano', with_us: true, place_id: null, place: null },
        ...{ can_move: false, too_big: true, out_to: null, back_to: null, photo: null },
      },
    ],
  }),
  '/rest/v1/rpc/places_for_things': () => all().map(({ id }) => ({ id, label: 'ABCD2345' })),
  '/rest/v1/rpc/move_own_thing': ({ p_item_id, p_location_id }) => {
    const thing = things.find((t) => t.id === p_item_id);
    // One that is always refused, to see how that looks.
    if (p_location_id === 'bin2')
      return { status: 400, message: 'Bin 2 is full. Choose another one.' };
    thing.back = isRoom(p_location_id) && !isRoom(thing.at) ? thing.at : null;
    thing.at = p_location_id;
    return null;
  },
  '/storage/v1/object/sign/item-photos/tent.jpg': () => ({ signedURL: '/object/tent.jpg' }),
};

createServer((req, res) => {
  let body = '';
  req.on('data', (part) => (body += part));
  req.on('end', () => {
    // In the log of a failed run this tells a slow watch from an app that never asked.
    console.log(new Date().toISOString().slice(11, 23), req.url);
    if (req.url === '/storage/v1/object/tent.jpg')
      return res.writeHead(200, { 'content-type': 'image/jpeg' }).end(photo);
    const answer = answers[req.url]?.(JSON.parse(body || '{}'));
    if (answer === undefined) return res.writeHead(404).end('{"message":"Not in the stand-in"}');
    res.writeHead(answer?.status ?? (answer ? 200 : 204), { 'content-type': 'application/json' });
    res.end(answer ? JSON.stringify(answer) : undefined);
  });
}).listen(PORT, '127.0.0.1', () => console.log(`Stand-in on ${PORT}`));
