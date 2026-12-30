import { router, Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { View, type ColorValue } from 'react-native';
import { LineIcon } from '@/components/line-icon';
import { PhotoLayer } from '@/components/photo-viewer';
import { SideMenu } from '@/components/side-menu';
import { SlideAway, SlidingTabBar, useTabBarHeight } from '@/components/slide-away';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

const ICON = 30;
const PLUS = 56;

const icon = (name: ComponentProps<typeof LineIcon>['name']) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <LineIcon name={name} size={ICON} color={color} width={1.8} />;
  };

/** Stands out above the bar, in the middle. */
function PlusIcon() {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.plus}>
      <LineIcon name="plus" size={30} color={colors.white} width={2.4} />
    </View>
  );
}

export default function TabsLayout() {
  const colors = useColors();
  const height = useTabBarHeight();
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
            <Tabs.Screen name="places" options={{ title: 'Places', tabBarIcon: icon('home') }} />
            <Tabs.Screen
              name="add"
              options={{
                title: 'Add',
                tabBarAccessibilityLabel: 'Add stuff',
                tabBarIcon: PlusIcon,
              }}
            />
            {/* Opens over the tabs, so that Back leads to the tab they were on. */}
            <Tabs.Screen
              name="scan"
              options={{
                title: 'Scan',
                tabBarAccessibilityLabel: 'Scan a label',
                tabBarIcon: icon('qr'),
              }}
              listeners={{
                tabPress: (e) => {
                  e.preventDefault();
                  router.push('/places/scan');
                },
              }}
            />
            <Tabs.Screen name="shop" options={{ title: 'Shop', tabBarIcon: icon('shop') }} />
            {/* Opened from the menu, which leaves the plus in the middle. */}
            <Tabs.Screen name="pickup" options={{ title: 'Transfer', href: null }} />
            <Tabs.Screen name="money" options={{ title: 'Money', href: null }} />
            <Tabs.Screen name="account" options={{ title: 'Account', href: null }} />
          </Tabs>
        </SlideAway>
      </SideMenu>
    </PhotoLayer>
  );
}

const useStyles = themedStyles((colors) => ({
  plus: {
    position: 'absolute',
    bottom: 0,
    width: PLUS,
    height: PLUS,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: PLUS / 2,
    borderWidth: 3,
    borderColor: colors.white,
    backgroundColor: colors.green,
  },
}));
