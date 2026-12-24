// Step 1 of intake: whose things are these? A bin that was looked up first (into…) goes along.
import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CustomerPicker } from '@/components/customer-picker';
import { Screen } from '@/components/primitives';

export default function PickCustomer() {
  const into = useLocalSearchParams<{ intoCode?: string; intoName?: string; intoKind?: string }>();
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Screen>
          <CustomerPicker
            onPick={(c) =>
              router.replace({
                pathname: '/intake/session',
                params: { ...into, customerId: c.id, name: c.full_name ?? c.email ?? '' },
              })
            }
            onNew={() => router.push({ pathname: '/intake/new-customer', params: into })}
          />
        </Screen>
      </ScrollView>
    </SafeAreaView>
  );
}
