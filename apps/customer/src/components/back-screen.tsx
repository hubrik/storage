// A screen one step in: a way back, a title, and what is under it.
import { touch } from '@storage/ui';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LineIcon } from '@/components/line-icon';
import { Button, Outcome } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

export const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

export function BackScreen({
  title,
  detail,
  loading,
  problem,
  onReload,
  children,
}: {
  title: string;
  detail?: string;
  /** Nothing to show yet. */
  loading?: boolean;
  /** Why there is nothing to show. */
  problem?: string;
  onReload?: () => Promise<void>;
  children?: ReactNode;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        refreshControl={
          onReload && (
            <RefreshControl
              refreshing={false}
              onRefresh={() => void onReload()}
              tintColor={colors.green}
            />
          )
        }
      >
        <Pressable accessibilityRole="button" onPress={goBack} style={styles.back}>
          <LineIcon name="back" />
          <Text style={styles.backText}>Back</Text>
        </Pressable>
        <View>
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          {!!detail && <Text style={styles.detail}>{detail}</Text>}
        </View>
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
      </ScrollView>
    </SafeAreaView>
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
  content: { padding: 20, paddingTop: 4, paddingBottom: 40, gap: 12 },
  back: {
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
  section: { marginTop: 10, fontFamily: type.semibold, fontSize: 18, color: colors.ink },
}));
