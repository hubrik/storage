import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { View, type ColorValue } from 'react-native';
import { LineIcon } from '@/components/line-icon';
import { PhotoLayer } from '@/components/photo-viewer';
import { SideMenu } from '@/components/side-menu';
import { SlideAway, SlidingTabBar, useTabBarHeight } from '@/components/slide-away';
import { type } from '@/lib/fonts';
import { useSession } from '@/lib/session';
import { themedStyles, useColors } from '@/lib/theme';

const ICON = 30;
const ROUND = 56;

const icon = (name: ComponentProps<typeof LineIcon>['name']) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <LineIcon name={name} size={ICON} color={color} width={1.8} />;
  };

/** Stands out above the bar, in the middle. */
function CameraIcon() {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.round}>
      <LineIcon name="camera" size={30} color={colors.white} />
    </View>
  );
}

export default function TabsLayout() {
  const colors = useColors();
  const height = useTabBarHeight();
  const { open } = useSession();
  const places = (
    <Tabs.Screen
      key="places"
      name="places"
      options={{ title: 'Places', tabBarIcon: icon('home') }}
    />
  );
  // In the middle of three, or of five.
  const camera = (
    <Tabs.Screen
      key="add"
      name="add"
      options={{
        title: 'Camera',
        tabBarIcon: CameraIcon,
      }}
    />
  );
  return (
    <PhotoLayer>
      <SideMenu>
        <SlideAway>
          <Tabs
            tabBar={(props) => <SlidingTabBar {...props} />}
            screenOptions={{
              headerShown: false,
              tabBarActiveTintColor: colors.green,
              tabBarInactiveTintColor: colors.muted,
              tabBarLabelStyle: { fontFamily: type.semibold, fontSize: 12 },
              tabBarStyle: {
                backgroundColor: colors.white,
                borderTopColor: colors.border,
                height,
              },
              tabBarIconStyle: { width: ICON + 4, height: ICON + 2 },
              sceneStyle: { backgroundColor: colors.paper },
            }}
          >
            <Tabs.Screen name="index" options={{ title: 'Stuff', tabBarIcon: icon('photos') }} />
            {open.money || open.selling ? [places, camera] : [camera, places]}
            <Tabs.Screen
              name="money"
              options={{
                title: 'Money',
                tabBarIcon: icon('money'),
                href: open.money ? undefined : null,
              }}
            />
            <Tabs.Screen
              name="shop"
              options={{
                title: 'Shop',
                tabBarIcon: icon('shop'),
                href: open.selling ? undefined : null,
              }}
            />
            {/* Opened from the menu, which leaves the camera in the middle. */}
            <Tabs.Screen name="pickup" options={{ title: 'Transfer', href: null }} />
            <Tabs.Screen name="account" options={{ title: 'Account', href: null }} />
          </Tabs>
        </SlideAway>
      </SideMenu>
    </PhotoLayer>
  );
}

const useStyles = themedStyles((colors) => ({
  round: {
    position: 'absolute',
    bottom: 0,
    width: ROUND,
    height: ROUND,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: ROUND / 2,
    borderWidth: 3,
    borderColor: colors.white,
    backgroundColor: colors.green,
  },
}));
