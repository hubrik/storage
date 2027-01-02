// The list for the insurer as a PDF, made on the phone or in the browser: with many photos it is more than
// our server may send back.
import { formatCents } from '@storage/core';
import type { PDFFont, PDFImage, PDFPage } from 'pdf-lib';
import type { StorageClient } from './client';
import { photoUrls } from './customer';
import {
  describeValues,
  INVENTORY_NOTE,
  inventoryDay,
  rowValues,
  type InsuranceRow,
} from './insurance';
import type { StuffChoice } from './my-stuff';
import { isPdf, receiptUrls } from './receipts';

const PAGE = { width: 612, height: 792, margin: 42 };
const ROW = 84;
const PHOTO = 68;
/** More, when there is something for the insurer to say about it. */
const MORE = 24;
const AT_ONCE = 8;

/** The letters a PDF has without a font of its own. Others lose their accent, or become a question mark. */
function printable(text: string, known: ReadonlySet<number>): string {
  return [...text.replace(/\s+/g, ' ').trim()]
    .map((c) => {
      const code = c.codePointAt(0) ?? 0;
      if (known.has(code)) return c;
      // Emoji, and what joins them.
      if (code > 0xffff || (code >= 0xfe00 && code <= 0xfe0f) || code === 0x200d) return '';
      const plain = c.normalize('NFD').charAt(0);
      return known.has(plain.charCodeAt(0)) ? plain : '?';
    })
    .join('')
    .trim();
}

/** In lines that fit. What does not fit in the last one ends in "…". */
function wrap(text: string, font: PDFFont, size: number, width: number, most: number): string[] {
  const fits = (t: string) => font.widthOfTextAtSize(t, size) <= width;
  const cut = (t: string) => {
    let short = t;
    while (short && !fits(`${short}…`)) short = short.slice(0, -1);
    return `${short.trimEnd()}…`;
  };
  const lines: string[] = [];
  let line = '';
  const words = text.split(' ').filter(Boolean);
  for (const [i, word] of words.entries()) {
    const longer = line ? `${line} ${word}` : word;
    if (fits(longer)) {
      line = longer;
      continue;
    }
    if (lines.length === most - 1)
      return [...lines, cut([line, ...words.slice(i)].join(' ').trim())];
    if (line) lines.push(line);
    line = fits(word) ? word : cut(word);
  }
  return line ? [...lines, line] : lines;
}

export type InventoryPdf = {
  bytes: Uint8Array;
  /** Photos and receipts that could not be put in. */
  missing: number;
};

export async function inventoryPdf(
  rows: readonly InsuranceRow[],
  {
    name,
    scope,
    owners,
    now = new Date(),
    photo,
    receipt,
  }: {
    /** Of whoever makes the claim. */
    name: string | null;
    /** What is on it, when that is not everything. */
    scope?: string;
    owners: readonly StuffChoice[];
    now?: Date;
    /** The JPEG of a photo by its path. Null when it cannot be had. */
    photo: (path: string) => Promise<ArrayBuffer | null>;
    /** The same for a receipt, a JPEG or a PDF. */
    receipt: (path: string) => Promise<ArrayBuffer | null>;
  },
): Promise<InventoryPdf> {
  // Only now: it is large, and most visits do not need it.
  const { degrees, PDFDocument, rgb, StandardFonts } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setTitle('Home inventory');
  doc.setCreator('STOR.IST');
  doc.setCreationDate(now);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const known = new Set(font.getCharacterSet());
  const ink = rgb(0.106, 0.122, 0.114);
  const muted = rgb(0.36, 0.384, 0.369);
  const line = rgb(0.85, 0.84, 0.81);
  const { width, height, margin } = PAGE;
  const right = width - margin;

  const images = new Map<string, PDFImage>();
  let missing = 0;
  const paths = [...new Set(rows.flatMap((r) => r.photo ?? []))];
  for (let i = 0; i < paths.length; i += AT_ONCE) {
    const some = await Promise.all(
      paths
        .slice(i, i + AT_ONCE)
        .map(async (path) => ({ path, jpeg: await photo(path).catch(() => null) })),
    );
    for (const { path, jpeg } of some)
      try {
        if (!jpeg) throw new Error('No photo');
        images.set(path, await doc.embedJpg(jpeg));
      } catch {
        missing++;
      }
  }

  // Each on a page of its own at the end, by its number.
  type Box = { x: number; y: number; width: number; height: number };
  type Sheet = {
    width: number;
    height: number;
    most: number;
    draw: (on: PDFPage, at: Box) => void;
  };
  const receipts = new Map<string, { number: number; name: string; sheets: Sheet[] }>();
  for (const r of rows)
    for (const path of r.receipts)
      try {
        const file = await receipt(path);
        if (!file) throw new Error('No receipt');
        const sheets: Sheet[] = [];
        if (isPdf(path)) {
          const from = await PDFDocument.load(file);
          // An empty page cannot be put in, and has nothing to show.
          for (const whole of from.getPages().filter((p) => p.node.Contents())) {
            const p = await doc.embedPage(whole);
            // A scan can lie on its side, with a note to turn it.
            const turn = ((whole.getRotation().angle % 360) + 360) % 360;
            const aside = turn % 180 !== 0;
            sheets.push({
              width: aside ? p.height : p.width,
              height: aside ? p.width : p.height,
              most: 2,
              draw: (on, { x, y, width: w, height: h }) =>
                on.drawPage(p, {
                  x: turn >= 180 ? x + w : x,
                  y: turn === 90 || turn === 180 ? y + h : y,
                  width: aside ? h : w,
                  height: aside ? w : h,
                  rotate: degrees(-turn),
                }),
            });
          }
          if (sheets.length === 0) throw new Error('Nothing in it');
        } else {
          const p = await doc.embedJpg(file);
          sheets.push({
            width: p.width,
            height: p.height,
            most: 1,
            draw: (on, at) => on.drawImage(p, at),
          });
        }
        receipts.set(path, { number: receipts.size + 1, name: r.name, sheets });
      } catch {
        missing++;
      }

  let page = doc.addPage([width, height]);
  let y = height - margin;
  const write = (
    text: string,
    at: { x?: number; y: number; size: number; strong?: boolean; quiet?: boolean; end?: number },
  ) => {
    const f = at.strong ? bold : font;
    const t = printable(text, known);
    const x = at.end === undefined ? (at.x ?? margin) : at.end - f.widthOfTextAtSize(t, at.size);
    page.drawText(t, { x, y: at.y, size: at.size, font: f, color: at.quiet ? muted : ink });
  };
  const rule = (at: number) =>
    page.drawLine({
      start: { x: margin, y: at },
      end: { x: right, y: at },
      thickness: 0.7,
      color: line,
    });

  write('Home inventory', { y: y - 20, size: 24, strong: true });
  write('STOR.IST', { y: y - 14, size: 11, strong: true, end: right });
  y -= 40;
  write(`${name ? `For ${name}. ` : ''}Made on ${inventoryDay(now)}.`, { y, size: 11 });
  y -= 16;
  write(
    `${rows.length} ${rows.length === 1 ? 'thing' : 'things'}${scope ? `. Only: ${scope}` : ''}`,
    { y, size: 11 },
  );
  y -= 14;
  for (const v of describeValues(rowValues(rows))) {
    y -= 16;
    write(v.label, { y, size: 12, strong: true });
    write(v.total, { y, size: 14, strong: true, end: right });
    y -= 13;
    write(v.detail, { y, size: 9.5, quiet: true });
    y -= 4;
  }
  y -= 14;
  for (const l of wrap(printable(INVENTORY_NOTE, known), font, 9.5, right - margin, 4)) {
    write(l, { y, size: 9.5, quiet: true });
    y -= 12;
  }
  y -= 10;

  const textX = margin + PHOTO + 12;
  const priceWidth = 104;
  const textWidth = right - priceWidth - 12 - textX;
  let place: string | undefined;
  for (const r of rows) {
    const fresh = r.where !== place;
    const numbers = r.receipts.flatMap((path) => receipts.get(path)?.number ?? []);
    const proof = [
      r.serial && `Serial number: ${r.serial}`,
      r.bought && `Bought: ${r.bought}`,
      numbers.length > 0 &&
        `${numbers.length === 1 ? 'Receipt' : 'Receipts'}: ${numbers.join(', ')}`,
    ]
      .filter(Boolean)
      .join(' · ');
    const row = ROW + (proof ? MORE : 0);
    if (y - (fresh ? 30 : 0) - row < margin + 16) {
      page = doc.addPage([width, height]);
      y = height - margin;
      place = undefined;
    }
    if (r.where !== place) {
      y -= 20;
      const title = wrap(printable(r.where, known), bold, 12.5, right - margin, 1)[0] ?? '';
      write(title, { y, size: 12.5, strong: true });
      y -= 8;
      place = r.where;
    }
    rule(y);
    const top = y - 8;
    const image = r.photo ? images.get(r.photo) : undefined;
    if (image) {
      const { width: w, height: h } = image.scaleToFit(PHOTO, PHOTO);
      page.drawImage(image, {
        x: margin + (PHOTO - w) / 2,
        y: top - (PHOTO + h) / 2,
        width: w,
        height: h,
      });
    } else
      page.drawRectangle({
        x: margin,
        y: top - PHOTO,
        width: PHOTO,
        height: PHOTO,
        borderColor: line,
        borderWidth: 0.7,
      });

    let at = top - 10;
    const put = (text: string | null | undefined, most: number, strong = false) => {
      if (!text) return;
      const size = strong ? 11 : 9;
      const f = strong ? bold : font;
      for (const l of wrap(printable(text, known), f, size, textWidth, most)) {
        // Never into the next thing.
        if (at < top - (row - 16)) return;
        write(l, { x: textX, y: at, size, strong, quiet: !strong });
        at -= strong ? 13 : 11;
      }
    };
    put(r.name, 2, true);
    put([r.brand, r.model].filter(Boolean).join(' '), 1);
    put(proof, 2);
    put(
      [r.category, r.color, r.condition && `Condition: ${r.condition.toLowerCase()}`]
        .filter(Boolean)
        .join(' · '),
      1,
    );
    put([r.marks, r.notes].filter(Boolean).join(' '), 2);
    const whose = owners.find((o) => o.key === r.owner)?.label;
    put(
      `${whose ? `Whose: ${whose}. ` : ''}On the list since ${inventoryDay(new Date(r.added))}`,
      1,
    );

    const price = (label: string, cents: number | null, from: number) => {
      write(label, { y: from, size: 8.5, quiet: true, end: right });
      write(cents === null ? 'Not known' : formatCents(cents), {
        y: from - 13,
        size: 11,
        strong: cents !== null,
        quiet: cents === null,
        end: right,
      });
    };
    price('Replacement cost', r.replacement, top - 9);
    price('Resale value', r.resale, top - 41);
    y -= row;
  }

  for (const { number, name: of, sheets } of receipts.values())
    for (const [i, sheet] of sheets.entries()) {
      page = doc.addPage([width, height]);
      const title = `Receipt ${number}: ${of}${sheets.length > 1 ? ` (${i + 1} of ${sheets.length})` : ''}`;
      write(wrap(printable(title, known), bold, 12.5, right - margin, 1)[0] ?? '', {
        y: height - margin - 12,
        size: 12.5,
        strong: true,
      });
      const [wide, tall] = [right - margin, height - 2 * margin - 30];
      const scale = Math.min(wide / sheet.width, tall / sheet.height, sheet.most);
      const size = { width: sheet.width * scale, height: sheet.height * scale };
      sheet.draw(page, {
        x: margin + (wide - size.width) / 2,
        y: height - margin - 24 - size.height,
        ...size,
      });
    }

  const pages = doc.getPages();
  for (const [i, p] of pages.entries()) {
    page = p;
    write(`Page ${i + 1} of ${pages.length}`, {
      y: margin - 16,
      size: 8.5,
      quiet: true,
      end: right,
    });
  }
  return { bytes: await doc.save(), missing };
}

/** Gets the photos and receipts for the list, by links that are made for all of them at once. */
export async function inventoryFiles(db: StorageClient, rows: readonly InsuranceRow[]) {
  const [photos, receipts] = await Promise.all([
    photoUrls(db, [...new Set(rows.flatMap((r) => r.photo ?? []))]),
    receiptUrls(
      db,
      rows.flatMap((r) => r.receipts),
    ),
  ]);
  const from = (urls: Record<string, string>) => async (path: string) => {
    const url = urls[path];
    const answer = url ? await fetch(url) : null;
    return answer?.ok ? answer.arrayBuffer() : null;
  };
  return { photo: from(photos), receipt: from(receipts) };
}

/** Why a PDF cannot go in the list later, before it is kept as a receipt. Null when it can. */
export async function receiptPdfProblem(bytes: ArrayBuffer): Promise<string | null> {
  const { PDFDocument, EncryptedPDFError } = await import('pdf-lib');
  try {
    const doc = await PDFDocument.load(bytes);
    return doc.getPageCount() > 20
      ? 'That PDF has more than 20 pages. Use one with only the receipt.'
      : null;
  } catch (e) {
    return e instanceof EncryptedPDFError
      ? 'That PDF is locked, so it cannot go in your inventory. Add a picture of the receipt instead.'
      : 'We could not read that PDF. Add a picture of the receipt instead.';
  }
}
