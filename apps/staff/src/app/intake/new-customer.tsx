import { createCustomer, newCustomerSchema } from '@storage/api';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, ErrorText, Field, Heading, Screen } from '@/components/primitives';
import { rememberCustomer } from '@/lib/recent-customers';
import { supabase } from '@/lib/supabase';

export default function NewCustomer() {
  const into = useLocalSearchParams<{ intoCode?: string; intoName?: string; intoKind?: string }>();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function save() {
    const parsed = newCustomerSchema.safeParse({
      full_name: fullName,
      email,
      phone: phone || undefined,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the details');
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const { profile } = await createCustomer(supabase, parsed.data);
      await rememberCustomer({
        id: profile.id,
        full_name: profile.full_name,
        email: profile.email,
        phone: parsed.data.phone ?? null,
      });
      router.replace({
        pathname: '/intake/session',
        params: { ...into, customerId: profile.id, name: profile.full_name ?? profile.email ?? '' },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No signal. Adding a customer needs a connection.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Screen>
          <Heading>New customer</Heading>
          <Body muted>They sign in later with this email to see their things.</Body>
          <Field label="Name" value={fullName} onChangeText={setFullName} autoComplete="name" />
          <Field
            label="Email"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
          />
          <Field
            label="Phone (optional)"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
          />
          {error && <ErrorText>{error}</ErrorText>}
          <Button
            label="Add and start intake"
            variant="go"
            busy={busy}
            onPress={() => void save()}
          />
          <Button label="Back" variant="secondary" onPress={() => router.back()} />
        </Screen>
      </ScrollView>
    </SafeAreaView>
  );
}
