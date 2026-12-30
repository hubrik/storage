// A screen one step in: a way back and a title, which slide away while scrolling, and what is under it.
import { touch } from '@storage/ui';
import { router } from 'expo-router';
import type { ComponentRef, ReactNode, Ref } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  Text,
  View,
  type ScrollView,
} from 'react-native';
import { LineIcon, type LineIconName } from '@/components/line-icon';
import { Button, Outcome } from '@/components/primitives';
import { SlidingPage } from '@/components/slide-away';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

export const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

type SmallLinkProps = { icon: LineIconName; label: string; onPress: () => void };

/** Another screen about this one, small and in brackets. */
function SmallLink({ icon, label, onPress }: SmallLinkProps) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.link, pressed && { opacity: 0.6 }]}
    >
      <Text style={styles.linkText}>(</Text>
      <LineIcon name={icon} size={16} color={colors.green} />
      <Text style={styles.linkText}>{label})</Text>
    </Pressable>
  );
}

export function BackScreen({
  title,
  link,
  where,
  detail,
  detailLink,
  settings,
  onBack = goBack,
  loading,
  problem,
  onReload,
  footer,
  ref,
  children,
}: {
  title: string;
  /** Beside the title. */
  link?: SmallLinkProps;
  /** What it is in, before the detail. A tap shows it on the map. */
  where?: { text: string; onPress: () => void };
  detail?: string;
  /** Beside the detail. */
  detailLink?: SmallLinkProps;
  /** An icon at the top right that opens what can be changed, and whether that is open. */
  settings?: { label: string; open: boolean; onPress: () => void };
  /** For a step within the screen: back to the one before it. */
  onBack?: () => void;
  /** Nothing to show yet. */
  loading?: boolean;
  /** Why there is nothing to show. */
  problem?: string;
  onReload?: () => Promise<void>;
  /** Stays at the bottom while the rest scrolls. */
  footer?: ReactNode;
  /** To scroll it from outside. */
  ref?: Ref<ComponentRef<typeof ScrollView>>;
  children?: ReactNode;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <SlidingPage
      ref={ref}
      footer={footer}
      above={4}
      contentStyle={{ gap: 12 }}
      refreshControl={(top) =>
        onReload && (
          <RefreshControl
            refreshing={false}
            progressViewOffset={top}
            onRefresh={() => void onReload()}
            tintColor={colors.green}
          />
        )
      }
      header={
        <>
          <View style={styles.top}>
            <Pressable accessibilityRole="button" onPress={onBack} style={styles.back}>
              <LineIcon name="back" />
              <Text style={styles.backText}>Back</Text>
            </Pressable>
            {settings && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={settings.label}
                aria-expanded={settings.open}
                onPress={settings.onPress}
                style={({ pressed }) => [styles.settings, pressed && { opacity: 0.6 }]}
              >
                <LineIcon name={settings.open ? 'close' : 'settings'} size={24} />
              </Pressable>
            )}
          </View>
          <View style={styles.besides}>
            <Text accessibilityRole="header" style={styles.title}>
              {title}
            </Text>
            {link && <SmallLink {...link} />}
          </View>
        </>
      }
    >
      {(!!where || !!detail || !!detailLink) && (
        <View style={styles.besides}>
          {where ? (
            <Pressable
              accessibilityRole="button"
              accessibilityHint="Shows it on the map"
              onPress={where.onPress}
              style={({ pressed }) => [styles.where, pressed && { opacity: 0.6 }]}
            >
              <LineIcon name="map" size={20} color={colors.green} />
              <Text style={[styles.detail, { flexShrink: 1 }]}>
                <Text style={styles.whereText}>{where.text}</Text>
                {!!detail && ` · ${detail}`}
              </Text>
            </Pressable>
          ) : (
            !!detail && <Text style={[styles.detail, { flexShrink: 1 }]}>{detail}</Text>
          )}
          {detailLink && <SmallLink {...detailLink} />}
        </View>
      )}
      {problem ? (
        <>
          <Outcome text={problem} />
          {onReload && (
            <Button label="Try again" variant="secondary" onPress={() => void onReload()} />
          )}
        </>
      ) : loading ? (
        <ActivityIndicator color={colors.green} />
      ) : (
        children
      )}
    </SlidingPage>
  );
}

export function SectionTitle({ children }: { children: string }) {
  const styles = useStyles();
  return (
    <Text accessibilityRole="header" style={styles.section}>
      {children}
    </Text>
  );
}

const useStyles = themedStyles((colors) => ({
  top: {
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  // The icon itself lines up with the right edge of what is under it.
  settings: {
    width: touch.min,
    height: touch.min,
    marginRight: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  back: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingRight: 12,
  },
  backText: { fontFamily: type.semibold, fontSize: 16, color: colors.ink },
  // A link that does not fit goes on the next line.
  besides: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10 },
  title: {
    flexShrink: 1,
    fontFamily: type.heading,
    fontSize: 22,
    lineHeight: 28,
    color: colors.ink,
  },
  link: { minHeight: touch.min, flexDirection: 'row', alignItems: 'center', gap: 3 },
  linkText: { fontFamily: type.body, fontSize: 15, lineHeight: 21, color: colors.green },
  detail: { fontFamily: type.body, fontSize: 15, lineHeight: 21, color: colors.muted },
  where: {
    flexShrink: 1,
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  whereText: { color: colors.green, textDecorationLine: 'underline' },
  section: { marginTop: 10, fontFamily: type.semibold, fontSize: 18, color: colors.ink },
}));
