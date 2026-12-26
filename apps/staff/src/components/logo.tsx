// The STOR.IST logo, read out as the screen's heading.
// 160 is the smallest the brand guide allows for the whole logo; below that, use the cube alone.
import { APP_NAME, logo, logoColors } from '@storage/ui';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useColors } from '@/lib/theme';

export function Logo({ width = 160, label = APP_NAME }: { width?: number; label?: string }) {
  const colors = useColors();
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={label}>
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
