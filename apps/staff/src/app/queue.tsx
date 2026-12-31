// What is waiting to send, and anything the server refused.
import { scannedBy, type QueueEntry } from '@storage/core';
import { radii } from '@storage/ui';
import { router } from 'expo-router';
import { FlatList, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, Heading, Screen } from '@/components/primitives';
import { useQueue } from '@/lib/queue';
import { forgetScans } from '@/lib/stops';
import { useColors } from '@/lib/theme';

function describe(entry: QueueEntry): string {
  const op = entry.op;
  switch (op.kind) {
    case 'intake':
      return `New item${op.title ? `: ${op.title}` : ''} into ${op.containerCode}`;
    case 'photo':
      return op.photoKind === 'door_verification' ? 'Door photo' : 'Item photo';
    case 'move_bin':
      return `Bin ${op.binCode} into locker ${op.shelfCode}`;
    case 'door_scan':
      return `Picked up${op.title ? `: ${op.title}` : ''} with label ${op.labelCode}`;
    case 'load_bin':
      return `${op.things.length} things into bin ${op.binCode}`;
    case 'receive_bin':
      return `Bin ${op.binCode} and what is in it into locker ${op.shelfCode}`;
    case 'sign_off':
      return `Sign-off by ${op.name}: ${op.count} things`;
    case 'receive':
      return `Label ${op.itemCode} into ${op.containerCode}`;
  }
}

export default function QueueScreen() {
  const colors = useColors();
  const { entries, waiting, failed, online, syncNow, retry, discard, lastError } = useQueue();
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Screen>
        <Heading>Waiting to send</Heading>
        <Body muted>
          {online ? 'Signal' : 'No signal'} · {waiting} waiting · {failed} need a look
        </Body>
        {lastError && waiting > 0 && <Body muted>Last try: {lastError}</Body>}
        <Button label="Send now" onPress={syncNow} />
        <FlatList
          data={entries}
          keyExtractor={(e) => e.id}
          contentContainerStyle={{ gap: 10 }}
          ListEmptyComponent={<Body muted>Everything is sent.</Body>}
          renderItem={({ item }) => (
            <View
              style={{
                backgroundColor: colors.white,
                borderRadius: radii.md,
                borderWidth: 1,
                borderColor: item.failed ? colors.danger : colors.border,
                padding: 14,
                gap: 8,
              }}
            >
              <Text style={{ fontSize: 17, fontWeight: '600', color: colors.ink }}>
                {describe(item)}
              </Text>
              {item.lastError && (
                <Text style={{ color: item.failed ? colors.danger : colors.muted }}>
                  {item.lastError}
                </Text>
              )}
              {item.failed && (
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Button label="Try again" onPress={() => retry(item.id)} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button
                      label="Remove"
                      variant="secondary"
                      onPress={() => {
                        discard(item.id);
                        void forgetScans(scannedBy(item.op));
                      }}
                    />
                  </View>
                </View>
              )}
            </View>
          )}
        />
        <Button label="Back" variant="secondary" onPress={() => router.back()} />
      </Screen>
    </SafeAreaView>
  );
}
