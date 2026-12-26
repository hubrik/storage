// The title at the top of each tab, with the STOR.IST cube to its left and the menu to its right.
import { cubeIcon, logoColors } from '@storage/ui';
import { Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { MenuButton } from '@/components/side-menu';
import { type } from '@/lib/fonts';
import { themedStyles } from '@/lib/theme';

const CUBE_HEIGHT = 22;

export function ScreenTitle({ children }: { children: string }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <View aria-hidden>
        <Svg
          width={(CUBE_HEIGHT * cubeIcon.width) / cubeIcon.height}
          height={CUBE_HEIGHT}
          viewBox={`0 0 ${cubeIcon.width} ${cubeIcon.height}`}
        >
          <Path d={cubeIcon.path} fill={logoColors.cube} />
        </Svg>
      </View>
      <Text accessibilityRole="header" style={styles.title}>
        {children}
      </Text>
      <MenuButton />
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: {
    flex: 1,
    fontFamily: type.heading,
    fontSize: 24,
    lineHeight: 30,
    color: colors.ink,
  },
}));
