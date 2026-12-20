// "A printed label scans correctly": render the PDF, rasterise it the way a printer would,
// and read it back with an independent QR decoder. Needs Ghostscript (`gs`).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { renderLabelsPdf } from './pdf';

const hasGs = (() => {
  try {
    execFileSync('gs', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasGs)('printed labels scan', () => {
  for (const [layout, dpi] of [
    ['thermal', 203], // typical thermal printer resolution
    ['sheet', 300],
  ] as const) {
    it(`decodes from a ${layout} print at ${dpi} dpi`, async () => {
      const dir = mkdtempSync(join(tmpdir(), 'labels-'));
      const pdfPath = join(dir, 'labels.pdf');
      const pngPath = join(dir, 'page.png');
      writeFileSync(
        pdfPath,
        await renderLabelsPdf(
          [{ code: 'K7MPQ2XZ', caption: 'B-14' }],
          layout,
          'https://storage.example',
        ),
      );
      execFileSync('gs', [
        '-q',
        '-dNOPAUSE',
        '-dBATCH',
        '-sDEVICE=pnggray',
        `-r${dpi}`,
        '-dFirstPage=1',
        '-dLastPage=1',
        `-sOutputFile=${pngPath}`,
        pdfPath,
      ]);
      const png = PNG.sync.read(readFileSync(pngPath));
      const rgba = new Uint8ClampedArray(png.data);
      const result = jsQR(rgba, png.width, png.height);
      expect(result?.data).toBe('https://storage.example/l/K7MPQ2XZ');
    });
  }
});
