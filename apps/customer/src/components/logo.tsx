// The STOR.IST logo, read out as the screen's heading unless a heading beside it says the name.
// 160 is the smallest the brand guide allows for the whole logo; below that, use the cube alone.
import { APP_NAME, logo, logoColors } from '@storage/ui';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useColors } from '@/lib/theme';

export function Logo({ width = 160, decorative }: { width?: number; decorative?: boolean }) {
  const colors = useColors();
  const spoken = decorative
    ? ({ 'aria-hidden': true } as const)
    : ({ accessible: true, accessibilityRole: 'header', accessibilityLabel: APP_NAME } as const);
  return (
    <View {...spoken}>
      <Svg
        width={width}
        height={(width * logo.height) / logo.width}
        viewBox={`0 0 ${logo.width} ${logo.height}`}
      >
        <Path d={logo.letters} fill={colors.logo} fillRule="evenodd" />
        <Path d={logo.cube} fill={logoColors.cube} fillRule="evenodd" />
      </Svg>
    </View>
  );
}
