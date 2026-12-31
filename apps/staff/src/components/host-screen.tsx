// The frame around a host's screens: loading, what went wrong, and the way back.
import { radii, touch } from '@storage/ui';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { themedStyles, useColors } from '@/lib/theme';
import { Button, ErrorText, Heading } from './primitives';

export function HostScreen({
  title,
  loading,
  error,
  onReload,
  back = 'Back',
  onBack = () => router.back(),
  children,
}: {
  title: string;
  loading?: boolean;
  error?: string | null;
  onReload?: () => void;
  back?: string;
  onBack?: () => void;
  children?: ReactNode;
}) {
  const colors = useColors();
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, padding: 20, gap: 14 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Heading>{title}</Heading>
        {error && <ErrorText>{error}</ErrorText>}
        {error && onReload && <Button label="Try again" onPress={onReload} />}
        {loading ? !error && <ActivityIndicator color={colors.green} /> : children}
        <Button label={back} variant="secondary" onPress={onBack} />
      </ScrollView>
    </SafeAreaView>
  );
}

/** One line to tap, in a list. */
export function HostRow({
  name,
  detail,
  onPress,
}: {
  name: string;
  detail: string;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}
    >
      <View style={{ flex: 1 }}>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.detail}>{detail}</Text>
      </View>
      <Text aria-hidden style={styles.name}>
        ›
      </Text>
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => ({
  row: {
    minHeight: touch.staff,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  name: { fontSize: 18, fontWeight: '700', color: colors.ink },
  detail: { fontSize: 15, lineHeight: 21, color: colors.muted },
}));
