import { APP_NAME, cubeIcon } from '@storage/ui';
import { PDFDocument, StandardFonts, degrees, rgb, type PDFPage, type PDFFont } from 'pdf-lib';
import QRCode from 'qrcode';

export type LabelLayout = 'thermal' | 'sheet';
export type PrintableLabel = { code: string; caption?: string | null };

const INCH = 72;
const LABEL = 2 * INCH; // 2 inch square labels
const INK = rgb(0.106, 0.122, 0.114);

/** The URL a label's QR code encodes. Any phone camera opens it; the staff app reads the code. */
export function labelUrl(siteUrl: string, code: string): string {
  return `${siteUrl.replace(/\/$/, '')}/l/${code}`;
}

function drawLabel(
  page: PDFPage,
  font: PDFFont,
  bold: PDFFont,
  x: number,
  y: number,
  label: PrintableLabel,
  siteUrl: string,
) {
  const qr = QRCode.create(labelUrl(siteUrl, label.code), { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const qrSize = 1.3 * INCH;
  const cell = qrSize / n;
  const qrX = x + (LABEL - qrSize) / 2;
  const qrTop = y + LABEL - 0.14 * INCH;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.modules.get(r, c)) {
        page.drawRectangle({
          x: qrX + c * cell,
          y: qrTop - (r + 1) * cell,
          width: cell,
          height: cell,
          color: INK,
        });
      }
    }
  }
  // Code in large type so people can read it when the camera cannot.
  const pretty = `${label.code.slice(0, 4)} ${label.code.slice(4)}`;
  const codeSize = 15;
  page.drawText(pretty, {
    x: x + (LABEL - bold.widthOfTextAtSize(pretty, codeSize)) / 2,
    y: qrTop - qrSize - 0.2 * INCH,
    size: codeSize,
    font: bold,
    color: INK,
  });
  // The cube and the name run up the left edge. The whole logo is too fine to print this small. A QR
  // code needs four blank cells around it, so they stop there.
  const nameSize = 6;
  const edge = qrX - 4 * cell;
  const cubeHeight = 0.09 * INCH;
  const cubeScale = cubeHeight / cubeIcon.height;
  const cubeWidth = cubeIcon.width * cubeScale;
  const gap = 2.5;
  const start = qrTop - (qrSize + cubeWidth + gap + bold.widthOfTextAtSize(APP_NAME, nameSize)) / 2;
  page.drawSvgPath(cubeIcon.path, {
    x: edge - cubeHeight,
    y: start,
    scale: cubeScale,
    rotate: degrees(90),
    color: rgb(0, 0, 0),
  });
  page.drawText(APP_NAME, {
    // Capitals are about 0.72 of the type size: this centres them on the cube.
    x: edge - (cubeHeight - 0.72 * nameSize) / 2,
    y: start + cubeWidth + gap,
    size: nameSize,
    font: bold,
    rotate: degrees(90),
    color: rgb(0, 0, 0),
  });
  if (!label.caption) return;
  const caption = label.caption.slice(0, 28);
  const capSize = 8;
  page.drawText(caption, {
    x: x + (LABEL - font.widthOfTextAtSize(caption, capSize)) / 2,
    y: qrTop - qrSize - 0.34 * INCH,
    size: capSize,
    font,
    color: INK,
  });
}

/**
 * thermal: one 2x2 inch page per label, for a thermal label printer.
 * sheet: US Letter with 2 inch squares (3 across, 5 down), as the fallback.
 */
export async function renderLabelsPdf(
  labels: PrintableLabel[],
  layout: LabelLayout,
  siteUrl: string,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${APP_NAME} labels (${labels.length})`);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  if (layout === 'thermal') {
    for (const label of labels) {
      const page = doc.addPage([LABEL, LABEL]);
      drawLabel(page, font, bold, 0, 0, label, siteUrl);
    }
  } else {
    const cols = 3;
    const rows = 5;
    const pageW = 8.5 * INCH;
    const pageH = 11 * INCH;
    const gapX = (pageW - cols * LABEL) / (cols + 1);
    const gapY = (pageH - rows * LABEL) / (rows + 1);
    let page: PDFPage | null = null;
    labels.forEach((label, i) => {
      const slot = i % (cols * rows);
      if (slot === 0) page = doc.addPage([pageW, pageH]);
      const col = slot % cols;
      const row = Math.floor(slot / cols);
      const x = gapX + col * (LABEL + gapX);
      const y = pageH - (gapY + (row + 1) * LABEL + row * gapY);
      page!.drawRectangle({
        x,
        y,
        width: LABEL,
        height: LABEL,
        borderColor: rgb(0.85, 0.84, 0.81),
        borderWidth: 0.5,
      });
      drawLabel(page!, font, bold, x, y, label, siteUrl);
    });
  }
  return doc.save();
}
