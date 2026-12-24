import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NewCustomerForm } from '@/components/new-customer-form';
import { Screen } from '@/components/primitives';

export default function NewCustomer() {
  const into = useLocalSearchParams<{ intoCode?: string; intoName?: string; intoKind?: string }>();
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Screen>
          <NewCustomerForm
            saveLabel="Add and start intake"
            onSaved={(c) =>
              router.replace({
                pathname: '/intake/session',
                params: { ...into, customerId: c.id, name: c.full_name ?? c.email ?? '' },
              })
            }
            onBack={() => router.back()}
          />
        </Screen>
      </ScrollView>
    </SafeAreaView>
  );
}
