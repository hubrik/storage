// A screen one step in: a way back and a title, which slide away while scrolling, and what is under it.
import { touch } from '@storage/ui';
import { router } from 'expo-router';
import type { ComponentRef, ReactNode, Ref } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, Text, type ScrollView } from 'react-native';
import { LineIcon } from '@/components/line-icon';
import { Button, Outcome } from '@/components/primitives';
import { SlidingPage } from '@/components/slide-away';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

export const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

export function BackScreen({
  title,
  where,
  detail,
  loading,
  problem,
  onReload,
  footer,
  ref,
  children,
}: {
  title: string;
  /** What it is in, before the detail. A tap shows it on the map. */
  where?: { text: string; onPress: () => void };
  detail?: string;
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
          <Pressable accessibilityRole="button" onPress={goBack} style={styles.back}>
            <LineIcon name="back" />
            <Text style={styles.backText}>Back</Text>
          </Pressable>
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
        </>
      }
    >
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
        !!detail && <Text style={styles.detail}>{detail}</Text>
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
  back: {
    marginBottom: 12,
    alignSelf: 'flex-start',
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingRight: 12,
  },
  backText: { fontFamily: type.semibold, fontSize: 16, color: colors.ink },
  title: { fontFamily: type.heading, fontSize: 22, lineHeight: 28, color: colors.ink },
  detail: { fontFamily: type.body, fontSize: 15, lineHeight: 21, color: colors.muted },
  where: {
    alignSelf: 'flex-start',
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  whereText: { color: colors.green, textDecorationLine: 'underline' },
  section: { marginTop: 10, fontFamily: type.semibold, fontSize: 18, color: colors.ink },
}));
