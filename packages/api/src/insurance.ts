// What someone's things are worth, and the list of them for an insurance claim. The same in the app and
// on the website.
import {
  addUp,
  boughtText,
  conditionInfo,
  formatCents,
  stillTheirs,
  wayTo,
  worthOf,
  type OwnPlace,
  type Total,
} from '@storage/core';
import { categoryName, listCategories, type Category } from './categories';
import type { StorageClient } from './client';
import type { MyItem } from './customer';
import { itemName, listPhoto, placeName, type StuffChoice } from './my-stuff';
import { listOwnPlaces } from './own-places';
import { listAllStuff, ownerChoices, ownerKey, type StuffOfAll } from './owners';
import type { Inventories } from './teams';

/** What it costs to buy everything again, and what it would sell for. */
export type Values = { things: number; replacement: Total; resale: Total };

const totals = (things: { replacement: number | null; resale: number | null }[]): Values => ({
  things: things.length,
  replacement: addUp(things.map((t) => t.replacement)),
  resale: addUp(things.map((t) => t.resale)),
});

/** Of what is still theirs. */
export const valuesOf = (
  items: readonly Pick<MyItem, 'status' | 'replacement_cost' | 'list_price' | 'estimated_value'>[],
): Values =>
  totals(
    items
      .filter(stillTheirs)
      .map((i) => ({ replacement: i.replacement_cost, resale: worthOf(i) ?? null })),
  );

const waitingText = ({ waiting }: Total) =>
  waiting > 0 ? ` ${waiting} ${waiting === 1 ? 'thing has' : 'things have'} none yet.` : '';

/** The two totals, each with a few words on what it is. */
export const describeValues = (v: Values) => [
  {
    key: 'replacement',
    label: 'Replacement cost',
    total: v.replacement.priced > 0 ? formatCents(v.replacement.cents) : 'Not known yet',
    detail: `To buy everything again, new.${waitingText(v.replacement)}`,
  },
  {
    key: 'resale',
    label: 'Resale value',
    total: v.resale.priced > 0 ? formatCents(v.resale.cents) : 'Not known yet',
    detail: `What it might sell for second-hand.${waitingText(v.resale)}`,
  },
];

/** One thing on the list for the insurer. */
export type InsuranceRow = {
  id: string;
  name: string;
  brand: string | null;
  model: string | null;
  category: string | null;
  condition: string | null;
  /** Marks and faults. */
  marks: string | null;
  color: string | null;
  notes: string | null;
  where: string;
  /** At home, also while it waits for a pickup. The rest is with us, or on its way. */
  home: boolean;
  /** Whose it is, as in the filters of My stuff. */
  owner: string;
  serial: string | null;
  /** When they bought it, in words. */
  bought: string | null;
  /** Where the files of its receipts are. */
  receipts: string[];
  /** The date it was put on the list: not when they bought it. */
  added: string;
  replacement: number | null;
  resale: number | null;
  photo: string | null;
};

const byText = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** What is still theirs, by place and then by name. */
export const inventoryRows = (
  items: readonly MyItem[],
  places: readonly OwnPlace[],
  categories: Category[],
): InsuranceRow[] =>
  items
    .filter(stillTheirs)
    .map((i) => ({
      id: i.id,
      name: itemName(i),
      brand: i.brand,
      model: i.model,
      category: categoryName(categories, i.category, i.kind) ?? null,
      condition: i.condition && conditionInfo(i.condition).label,
      marks: i.condition_note,
      color: i.color,
      notes: i.description,
      where: i.in_own_place
        ? // In a shared space of someone else, only its name is known here.
          wayTo(places, i.location?.id ?? null)
            .map((p) => p.name)
            .join(' › ') ||
          (i.location?.name ?? 'In no place yet')
        : i.status === 'expected'
          ? 'Waiting for a pickup'
          : i.status === 'in_transit'
            ? 'On its way to STOR.IST'
            : ['STOR.IST storage', placeName(i)].filter(Boolean).join(' › '),
      home: i.in_own_place || i.status === 'expected',
      owner: ownerKey(i),
      serial: i.insurance?.serial_number ?? null,
      bought: i.insurance?.bought_on ? boughtText(i.insurance.bought_on) : null,
      receipts: i.receipts.map((r) => r.storage_path),
      added: i.created_at,
      replacement: i.replacement_cost,
      resale: worthOf(i) ?? null,
      photo: listPhoto(i) ?? null,
    }))
    .sort((a, b) => byText.compare(a.where, b.where) || byText.compare(a.name, b.name));

export type InsuranceInventory = { rows: InsuranceRow[]; owners: StuffChoice[] };

/** Everything on My stuff, as rows, and whose it is when it is not all of one. */
export async function getInsuranceInventory(
  db: StorageClient,
  all: Inventories,
): Promise<InsuranceInventory> {
  const accounts = [...new Set(all.map((i) => i.ownerId))];
  const [stuff, categories, places] = await Promise.all([
    listAllStuff(db, all),
    // The list works without these two.
    listCategories(db).catch(() => []),
    Promise.all(accounts.map((id) => listOwnPlaces(db, id).catch(() => []))),
  ]);
  const items = stuff.items.filter(stillTheirs);
  const own = [...new Map(places.flat().map((p) => [p.id, p])).values()];
  const of: StuffOfAll = { items, owners: stuff.owners };
  return { rows: inventoryRows(items, own, categories), owners: ownerChoices(of, all) };
}

/** Which things go on the list: a fire at home is not about what we store. */
export type InventoryChoice = { where: 'all' | 'home' | 'stored'; owner: string | null };
export const WHOLE_INVENTORY: InventoryChoice = { where: 'all', owner: null };

export const INVENTORY_PLACES: { key: InventoryChoice['where']; label: string }[] = [
  { key: 'all', label: 'Everywhere' },
  { key: 'home', label: 'At home' },
  { key: 'stored', label: 'With STOR.IST' },
];

export const pickRows = (rows: readonly InsuranceRow[], { where, owner }: InventoryChoice) =>
  rows.filter(
    (r) =>
      (where === 'all' || r.home === (where === 'home')) && (owner === null || r.owner === owner),
  );

export const rowValues = (rows: readonly InsuranceRow[]): Values => totals([...rows]);

/** How much of what an insurer asks for is there, and where to add the rest. */
export function describeProof(rows: readonly InsuranceRow[]): string {
  const count = (has: (r: InsuranceRow) => unknown) => rows.filter((r) => !!has(r)).length;
  return `With a receipt: ${count((r) => r.receipts.length)} of ${rows.length}. With a serial number: ${count((r) => r.serial)}. With a purchase date: ${count((r) => r.bought)}. You add these on the page of each thing.`;
}

/** In the file, and on the page where it is made. */
export const INVENTORY_NOTE =
  'The values are estimates in Canadian dollars, and many were worked out by AI from a photo or a name. They are not an appraisal. Check them before you send the list.';

/** "stor-ist-inventory-2027-01-02" */
export const inventoryFileName = (now = new Date()) =>
  `stor-ist-inventory-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/** "January 2, 2027", where they are. */
export const inventoryDay = (date: Date) =>
  date.toLocaleDateString('en-CA', { month: 'long', day: 'numeric', year: 'numeric' });

/** A spreadsheet runs a cell that starts with one of these as a formula. */
const cell = (value: string) => {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
const dollars = (cents: number | null) => (cents === null ? '' : (cents / 100).toFixed(2));

/** For a spreadsheet, with a row for each thing. */
export function inventoryCsv(rows: readonly InsuranceRow[], owners: readonly StuffChoice[]) {
  const columns: [string, (r: InsuranceRow) => string][] = [
    ['Name', (r) => r.name],
    ['Brand', (r) => r.brand ?? ''],
    ['Model', (r) => r.model ?? ''],
    ['Serial number', (r) => r.serial ?? ''],
    ['Bought', (r) => r.bought ?? ''],
    ['Receipts', (r) => (r.receipts.length > 0 ? String(r.receipts.length) : '')],
    ['Category', (r) => r.category ?? ''],
    ['Condition', (r) => r.condition ?? ''],
    ['Marks and faults', (r) => r.marks ?? ''],
    ['Colour', (r) => r.color ?? ''],
    ['Notes', (r) => r.notes ?? ''],
    ['Where it is', (r) => r.where],
    ...(owners.length > 0
      ? [
          ['Whose it is', (r) => owners.find((o) => o.key === r.owner)?.label ?? ''] satisfies [
            string,
            (r: InsuranceRow) => string,
          ],
        ]
      : []),
    ['On the list since', (r) => r.added.slice(0, 10)],
    ['Replacement cost (CAD)', (r) => dollars(r.replacement)],
    ['Resale value (CAD)', (r) => dollars(r.resale)],
  ];
  const lines = [
    columns.map(([name]) => cell(name)),
    ...rows.map((r) => columns.map(([, of]) => cell(of(r)))),
  ];
  // Excel needs the mark in front to read é and the like.
  return `\uFEFF${lines.map((l) => l.join(',')).join('\r\n')}\r\n`;
}

/** "Sam Helper, at home", for on the file. Undefined when everything is on it. */
export function inventoryScope(
  { where, owner }: InventoryChoice,
  owners: readonly StuffChoice[],
): string | undefined {
  const whose = owners.find((o) => o.key === owner)?.label;
  const place = where === 'home' ? 'at home' : where === 'stored' ? 'with STOR.IST' : undefined;
  return [whose, place].filter(Boolean).join(', ') || undefined;
}

/** After the file was made. */
export const inventoryReady = (missing: number) =>
  `Your list is ready.${missing > 0 ? ` ${missing} ${missing === 1 ? 'photo or receipt' : 'photos or receipts'} could not be added. Try again for ${missing === 1 ? 'it' : 'them'}.` : ''}`;
