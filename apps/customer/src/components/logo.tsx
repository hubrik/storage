// The STOR.IST logo, read out as the screen's heading unless a heading beside it says the name.
import { APP_NAME, logo, logoColors } from '@storage/ui';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

export function Logo({ width = 200, decorative }: { width?: number; decorative?: boolean }) {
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
        <Path d={logo.letters} fill={logoColors.letters} fillRule="evenodd" />
        <Path d={logo.cube} fill={logoColors.cube} fillRule="evenodd" />
      </Svg>
    </View>
  );
}
