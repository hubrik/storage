import QRCode from 'qrcode';
import { env } from '@/lib/env';

/** Room around the code, in squares. Cameras need it. */
const EDGE = 4;

/** A code to scan with a phone, which leads to the app for that phone. Dark on white in dark mode too. */
export function AppQrCode({ className }: { className?: string }) {
  const { modules } = QRCode.create(`${env.NEXT_PUBLIC_SITE_URL}/app`, {
    errorCorrectionLevel: 'M',
  });
  const size = modules.size + 2 * EDGE;
  let squares = '';
  for (let row = 0; row < modules.size; row++)
    for (let column = 0; column < modules.size; column++)
      if (modules.get(row, column)) squares += `M${column + EDGE} ${row + EDGE}h1v1h-1z`;
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="QR code to get the app"
      shapeRendering="crispEdges"
      className={className}
    >
      <rect width={size} height={size} rx="2" fill="#ffffff" />
      <path d={squares} fill="#012416" />
    </svg>
  );
}
