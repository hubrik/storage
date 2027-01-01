// Small line icons for buttons.

import type { ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useColors } from '@/lib/theme';

const PATHS = {
  filters: 'M4 7h9 M17 7h3 M15 5v4 M4 17h3 M11 17h9 M9 15v4',
  photos: 'M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z',
  camera: 'M4 8h4l2-3h4l2 3h4v11H4z M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  picture: 'M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M15 9h.01',
  list: 'M4 6h.01 M4 12h.01 M4 18h.01 M9 6h11 M9 12h11 M9 18h11',
  down: 'M6 9l6 6 6-6',
  up: 'M6 15l6-6 6 6',
  next: 'M9 6l6 6-6 6',
  close: 'M6 6l12 12 M18 6L6 18',
  plus: 'M12 5v14 M5 12h14',
  minus: 'M5 12h14',
  check: 'M5 12l5 5L20 7',
  box: 'M4 7l8-4 8 4v10l-8 4-8-4z M4 7l8 4 8-4 M12 11v10',
  // Into the box, and out of it.
  bring: 'M5 11v9h14v-9 M12 3v11 M8 10l4 4 4-4',
  take: 'M5 11v9h14v-9 M12 14V3 M8 7l4-4 4 4',
  back: 'M15 6l-6 6 6 6',
  home: 'M3 11l9-7 9 7 M5 10v10h14V10',
  scan: 'M4 8V4h4 M16 4h4v4 M20 16v4h-4 M8 20H4v-4 M8 12h8',
  qr: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h2v2 M20 14v2 M14 20h2 M18 18h2v2',
  printer: 'M7 8V3h10v5 M7 17H4V8h16v9h-3 M7 14h10v7H7z',
  menu: 'M4 7h16 M4 12h16 M4 17h16',
  truck:
    'M3 7h11v9H3z M14 10h4l3 3v3h-7z M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  money:
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M15 9c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2.2 0 3.2 6 1.4 6 4.6 0 1.4-1.3 2.2-3 2.2-1.4 0-2.5-.5-3-1.5 M12 6v12',
  shop: 'M5 8h14l1 13H4z M8.5 11V7a3.5 3.5 0 0 1 7 0v4',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21c1-4 4-6 8-6s7 2 8 6',
  people:
    'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M2.5 20c.8-3.6 3-5.5 6.5-5.5s5.7 1.9 6.5 5.5 M16 4.5a3.5 3.5 0 0 1 0 6.5 M18 15c1.9.8 3 2.4 3.5 5',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 11v5 M12 8h.01',
  message: 'M4 5h16v11H9l-5 4z',
  settings:
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z',
  select: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M8 12l3 3 5-6',
  turn: 'M20 11a8 8 0 1 0-2.3 6 M20 4v7h-7',
  move: 'M5 12h14 M13 6l6 6-6 6',
  leave: 'M10 4H5v16h5 M15 8l4 4-4 4 M19 12H9',
  tag: 'M3 12l9-9h8v8l-9 9z M15.5 7.5h.01',
  pencil: 'M4 20h4L19 9l-4-4L4 16z M13 7l4 4',
  sparkle: 'M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v5 M14 11v5',
  // Places without a photo.
  locker: 'M6 4h12v16H6z M6 9.3h12 M6 14.6h12',
  door: 'M7 20V4h10v16 M4 20h16 M14 12h.01',
  floor: 'M12 4l9 5-9 5-9-5z M3 14l9 5 9-5',
  map: 'M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2z M9 4v14 M15 6v14',
} as const;
export type LineIconName = keyof typeof PATHS;

export function LineIcon({
  name,
  size = 20,
  color,
  width = 2,
}: {
  name: LineIconName;
  size?: number;
  color?: ColorValue;
  width?: number;
}) {
  const colors = useColors();
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color ?? colors.ink}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d={PATHS[name]} />
    </Svg>
  );
}
