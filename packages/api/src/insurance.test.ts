import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import jpeg from 'jpeg-js';
import type { MyItem } from './customer';
import {
  describeProof,
  describeValues,
  inventoryCsv,
  inventoryRows,
  inventoryScope,
  pickRows,
  valuesOf,
  WHOLE_INVENTORY,
} from './insurance';
import { inventoryPdf, receiptPdfProblem } from './inventory-pdf';

const ME = '00000000-0000-4000-8000-000000000001';
const thing = (part: Partial<MyItem>): MyItem => ({
  id: crypto.randomUUID(),
  owner_id: ME,
  shared: false,
  title: 'Lamp',
  description: null,
  status: 'stored',
  size_category: null,
  floor_price: null,
  list_price: null,
  estimated_value: null,
  replacement_cost: null,
  listed_at: null,
  created_at: '2026-12-24T18:00:00Z',
  category: null,
  kind: null,
  sorted_in: null,
  sort_guesses: null,
  brand: null,
  model: null,
  condition: null,
  condition_note: null,
  color: null,
  tags: [],
  label_id: null,
  in_own_place: true,
  to_storage_at: null,
  home_location_id: null,
  location: null,
  posts: [],
  own_sale: null,
  home_listing: null,
  home_sales: [],
  photos: [],
  insurance: null,
  receipts: [],
  ...part,
});

describe('what things are worth', () => {
  it('adds up both values of what is still theirs, and says what has none', () => {
    const v = valuesOf([
      thing({ replacement_cost: 120000, estimated_value: 40000 }),
      // Their own price counts over the estimate.
      thing({ replacement_cost: 5000, estimated_value: 2000, list_price: 3000 }),
      thing({}),
      thing({ status: 'handed_over', replacement_cost: 99900, estimated_value: 99900 }),
    ]);
    expect(v.things).toBe(3);
    expect(describeValues(v).map((d) => [d.total, d.detail])).toEqual([
      ['$1,250', 'To buy everything again, new. 1 thing has none yet.'],
      ['$430', 'What it might sell for second-hand. 1 thing has none yet.'],
    ]);
  });
  it('does not say $0 when nothing is known', () => {
    expect(describeValues(valuesOf([thing({})])).map((d) => d.total)).toEqual([
      'Not known yet',
      'Not known yet',
    ]);
  });
});

describe('the list for the insurer', () => {
  const rows = inventoryRows(
    [
      thing({
        title: 'Zither',
        in_own_place: false,
        location: { id: ME, name: 'B-21', kind: 'bin', owner_id: null },
      }),
      thing({ title: '=SUM(A1), "big"', replacement_cost: 12050, description: 'one\ntwo' }),
      thing({ title: 'Sold', status: 'sold' }),
      thing({ title: 'Sofa', status: 'expected', in_own_place: false }),
    ],
    [],
    [],
  );
  it('has what is still theirs, by place, and can be narrowed', () => {
    expect(rows.map((r) => [r.name, r.where])).toEqual([
      ['=SUM(A1), "big"', 'In no place yet'],
      ['Zither', 'STOR.IST storage › Bin B-21'],
      ['Sofa', 'Waiting for a pickup'],
    ]);
    // Not picked up yet, so still at home.
    expect(pickRows(rows, { ...WHOLE_INVENTORY, where: 'home' })).toHaveLength(2);
    expect(pickRows(rows, { ...WHOLE_INVENTORY, where: 'stored' }).map((r) => r.name)).toEqual([
      'Zither',
    ]);
    expect(pickRows(rows, { ...WHOLE_INVENTORY, owner: 'someone' })).toEqual([]);
    expect(inventoryScope({ where: 'home', owner: 'a' }, [{ key: 'a', label: 'Sam' }])).toBe(
      'Sam, at home',
    );
  });
  it('is safe to open as a spreadsheet', () => {
    const csv = inventoryCsv(rows, []);
    expect(csv).toContain(`\r\n"'=SUM(A1), ""big""",`);
    expect(csv).toContain('"one\ntwo"');
    expect(csv).toContain(',120.50,');
    expect(csv).not.toContain('Whose it is');
  });
  it('makes a PDF of any name, over several pages, and counts the photos that failed', async () => {
    const pixels = { data: Buffer.alloc(8 * 4 * 4, 200), width: 8, height: 4 };
    const photo = new Uint8Array(jpeg.encode(pixels, 80).data);
    const names = ['Chaise à bascule 🪑', 'Šálek', '茶碗', 'x'.repeat(300)];
    const [row] = rows;
    if (!row) throw new Error('No row');
    const many = Array.from({ length: 30 }, (_, i) => ({
      ...row,
      id: String(i),
      name: names[i % 4] ?? '',
      notes: 'A long note about it. '.repeat(40),
      photo: i < 3 ? `p${i}` : null,
    }));
    const { bytes, missing } = await inventoryPdf(many, {
      name: 'Zoë Ω',
      owners: [],
      photo: async (path) =>
        path === 'p0' ? photo.slice().buffer : path === 'p1' ? new ArrayBuffer(3) : null,
      receipt: async () => null,
    });
    expect(missing).toBe(2);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(5);
    const empty = await inventoryPdf([], {
      name: null,
      owners: [],
      photo: async () => null,
      receipt: async () => null,
    });
    expect((await PDFDocument.load(empty.bytes)).getPageCount()).toBe(1);
  });
  it('has the serial number, when it was bought and the receipts, each on a page at the end', async () => {
    const of = inventoryRows(
      [
        thing({
          insurance: { serial_number: 'W123', bought_on: '2021-06-14' },
          receipts: ['a.jpg', 'b.pdf', 'gone.pdf'].map((storage_path) => ({
            id: ME,
            storage_path,
            created_at: '2027-01-01T00:00:00Z',
          })),
        }),
        thing({ title: 'Chair' }),
      ],
      [],
      [],
    );
    expect(inventoryCsv(of, [])).toContain('\r\nLamp,,,W123,"June 14, 2021",3,');
    expect(describeProof(of)).toContain(
      'With a receipt: 1 of 2. With a serial number: 1. With a purchase date: 1.',
    );
    const pixels = { data: Buffer.alloc(8 * 4 * 4, 200), width: 8, height: 4 };
    const picture = new Uint8Array(jpeg.encode(pixels, 80).data).slice().buffer;
    const two = await PDFDocument.create();
    two.addPage().drawText('One');
    two.addPage([200, 900]).drawText('Two');
    const pdf = (await two.save()).slice().buffer;
    const { bytes, missing } = await inventoryPdf(of, {
      name: null,
      owners: [],
      photo: async () => null,
      receipt: async (path) => (path === 'a.jpg' ? picture : path === 'b.pdf' ? pdf : null),
    });
    expect(missing).toBe(1);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(4);
    expect(await receiptPdfProblem(pdf)).toBeNull();
    expect(await receiptPdfProblem(new ArrayBuffer(9))).toContain('could not read');
  });
});
