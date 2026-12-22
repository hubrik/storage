// Always-visible line saying whether scans are waiting to send.
import { colors } from '@storage/ui';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useQueue } from '@/lib/queue';

export function SyncBanner() {
  const { waiting, failed, online, syncing } = useQueue();
  let text: string;
  let tone: 'ok' | 'wait' | 'bad' = 'ok';
  if (failed > 0) {
    text = `${failed} need a look`;
    tone = 'bad';
  } else if (waiting > 0) {
    text = online
      ? syncing
        ? `Sending ${waiting}…`
        : `${waiting} waiting to send`
      : `No signal · ${waiting} saved on this phone`;
    tone = 'wait';
  } else {
    text = online ? 'All sent' : 'No signal · nothing waiting';
  }
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push('/queue')}
      style={[styles.banner, styles[tone]]}
    >
      <Text style={[styles.text, tone !== 'ok' && { color: colors.white }]}>{text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 10 },
  ok: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border },
  wait: { backgroundColor: colors.saleOrange },
  bad: { backgroundColor: colors.danger },
  text: { fontSize: 16, fontWeight: '600', color: colors.ink },
});
