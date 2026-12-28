// The menu that slides in from the right, with everything there is to open. The button for it is next
// to the title of each tab. It is a layer over the tabs and not a Modal: iOS does not open a screen
// while a Modal is still closing.
import { APP_NAME, radii, touch } from '@storage/ui';
import { router, usePathname, type Href } from 'expo-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { BackHandler, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, SlideInRight, SlideOutRight } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LineIcon } from '@/components/line-icon';
import { ThemeChoices } from '@/components/theme-choices';
import { type } from '@/lib/fonts';
import { useHasOwnPlaces } from '@/lib/own-places';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { themedStyles, useColors } from '@/lib/theme';

type Icon = ComponentProps<typeof LineIcon>['name'];
const MS = 220;

const OpenMenu = createContext<(() => void) | undefined>(undefined);

/** Around the tabs. */
export function SideMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  return (
    <OpenMenu.Provider value={show}>
      {/* What is under the menu is not read out while it is open. */}
      <View style={{ flex: 1 }} aria-hidden={Platform.OS !== 'web' && open}>
        {children}
      </View>
      {open && <Panel onClose={() => setOpen(false)} />}
    </OpenMenu.Provider>
  );
}

export function MenuButton() {
  const styles = useStyles();
  const open = useContext(OpenMenu);
  if (!open) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Menu"
      onPress={open}
      style={styles.button}
    >
      <LineIcon name="menu" size={26} />
    </Pressable>
  );
}

function Panel({ onClose }: { onClose: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  const { profile, session } = useSession();
  const path = usePathname();
  const ownPlaces = useHasOwnPlaces();

  // The back button of an Android phone closes the menu first.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => back.remove();
  }, [onClose]);

  const line = (icon: Icon, label: string, onPress: () => void, here = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: here }}
      onPress={() => {
        onClose();
        onPress();
      }}
      style={({ pressed }) => [styles.line, (here || pressed) && styles.here]}
    >
      <LineIcon name={icon} size={24} color={here ? colors.greenDark : colors.ink} />
      <Text style={[styles.label, here && { color: colors.greenDark }]}>{label}</Text>
    </Pressable>
  );
  const tab = (icon: Icon, label: string, to: Href & string) =>
    line(icon, label, () => router.navigate(to), path === to);

  return (
    <View
      style={StyleSheet.absoluteFill}
      role="dialog"
      aria-modal
      aria-label="Menu"
      accessibilityViewIsModal
      onAccessibilityEscape={onClose}
    >
      <Animated.View
        entering={FadeIn.duration(MS)}
        exiting={FadeOut.duration(MS)}
        style={[StyleSheet.absoluteFill, styles.shade]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close the menu"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      <Animated.View
        entering={SlideInRight.duration(MS)}
        exiting={SlideOutRight.duration(MS)}
        style={styles.panel}
      >
        <SafeAreaView edges={['top', 'bottom', 'right']} style={{ flex: 1 }}>
          <View style={styles.top}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.name}>{profile?.full_name || APP_NAME}</Text>
              <Text style={styles.email}>{profile?.email ?? session?.user.email}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={onClose}
              style={styles.button}
            >
              <LineIcon name="close" size={24} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.lines}>
            {tab('photos', 'My stuff', '/')}
            {tab('plus', 'Add stuff', '/add')}
            {ownPlaces && tab('home', 'My places', '/places')}
            {ownPlaces && line('scan', 'Scan a label', () => router.push('/places/scan'))}
            {tab('truck', 'Transfer', '/pickup')}
            {line('box', 'Have a bin delivered', () => router.push('/delivery'))}
            {tab('money', 'Money', '/money')}
            {tab('shop', 'Shop', '/shop')}
            <View style={styles.rule} />
            {tab('person', 'Account', '/account')}
            {line('people', 'Your team', () => router.push('/team'))}
            {line('message', 'Send us feedback', () =>
              router.push({ pathname: '/feedback', params: { from: 'Menu' } }),
            )}
            {line('leave', 'Sign out', () => void supabase.auth.signOut())}
            <View style={styles.rule} />
            <ThemeChoices />
          </ScrollView>
        </SafeAreaView>
      </Animated.View>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  button: {
    width: touch.min,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shade: { backgroundColor: colors.shade },
  panel: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: '82%',
    maxWidth: 340,
    borderTopLeftRadius: radii.xl,
    borderBottomLeftRadius: radii.xl,
    backgroundColor: colors.paper,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingLeft: 24,
    paddingRight: 12,
    paddingTop: 12,
    paddingBottom: 12,
  },
  name: { fontFamily: type.heading, fontSize: 22, lineHeight: 28, color: colors.ink },
  email: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  lines: { paddingHorizontal: 12, paddingBottom: 20, gap: 2 },
  line: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 12,
    borderRadius: radii.md,
  },
  here: { backgroundColor: colors.greenTint },
  label: { flex: 1, fontFamily: type.semibold, fontSize: 17, color: colors.ink },
  rule: { height: 1, marginVertical: 8, marginHorizontal: 12, backgroundColor: colors.border },
}));
