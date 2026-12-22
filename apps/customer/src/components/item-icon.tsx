// A simple box outline for items without a photo, in the colour of their group.
import Svg, { Path } from 'react-native-svg';

export function BoxIcon({ size, color }: { size: number; color: string }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={1.4}
      strokeLinejoin="round"
    >
      <Path d="M4 7l8-4 8 4v10l-8 4-8-4z M4 7l8 4 8-4 M12 11v10" />
    </Svg>
  );
}
