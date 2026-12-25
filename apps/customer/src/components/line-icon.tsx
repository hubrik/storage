// Small line icons for buttons.
import { colors } from '@storage/ui';
import Svg, { Path } from 'react-native-svg';

const PATHS = {
  filters: 'M4 7h9 M17 7h3 M15 5v4 M4 17h3 M11 17h9 M9 15v4',
  photos: 'M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z',
  list: 'M4 6h.01 M4 12h.01 M4 18h.01 M9 6h11 M9 12h11 M9 18h11',
  down: 'M6 9l6 6 6-6',
  next: 'M9 6l6 6-6 6',
  close: 'M6 6l12 12 M18 6L6 18',
  plus: 'M12 5v14 M5 12h14',
  minus: 'M5 12h14',
  check: 'M5 12l5 5L20 7',
  back: 'M15 6l-6 6 6 6',
  home: 'M3 11l9-7 9 7 M5 10v10h14V10',
  scan: 'M4 8V4h4 M16 4h4v4 M20 16v4h-4 M8 20H4v-4 M8 12h8',
  map: 'M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2z M9 4v14 M15 6v14',
} as const;

export function LineIcon({
  name,
  size = 20,
  color = colors.ink,
}: {
  name: keyof typeof PATHS;
  size?: number;
  color?: string;
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d={PATHS[name]} />
    </Svg>
  );
}
