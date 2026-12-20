import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { labelUrl, renderLabelsPdf } from './pdf';

const labels = Array.from({ length: 16 }, (_, i) => ({
  code: `ABCDEF${'23456789ABCDEFGHJK'[i]}2`,
}));

describe('label PDF', () => {
  it('builds the QR URL', () => {
    expect(labelUrl('https://storage.ai/', 'K7MPQ2XZ')).toBe('https://storage.ai/l/K7MPQ2XZ');
  });
  it('makes one 2 inch page per label for thermal printers', async () => {
    const doc = await PDFDocument.load(
      await renderLabelsPdf(labels, 'thermal', 'http://localhost:3000'),
    );
    expect(doc.getPageCount()).toBe(16);
    expect(doc.getPage(0).getSize()).toEqual({ width: 144, height: 144 });
  });
  it('puts 15 labels on each Letter sheet', async () => {
    const doc = await PDFDocument.load(
      await renderLabelsPdf(labels, 'sheet', 'http://localhost:3000'),
    );
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
  });
});
