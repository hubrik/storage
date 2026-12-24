// A customer staff add on the spot.
import { createCustomer, newCustomerSchema } from '@storage/api';
import { useState } from 'react';
import { rememberCustomer, type RecentCustomer } from '@/lib/recent-customers';
import { supabase } from '@/lib/supabase';
import { Body, Button, ErrorText, Field, Heading } from './primitives';

export function NewCustomerForm({
  saveLabel,
  onSaved,
  onBack,
}: {
  saveLabel: string;
  onSaved: (customer: RecentCustomer) => void;
  onBack: () => void;
}) {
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
      const customer = {
        id: profile.id,
        full_name: profile.full_name,
        email: profile.email,
        phone: parsed.data.phone ?? null,
      };
      await rememberCustomer(customer);
      onSaved(customer);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No signal. Adding a customer needs a connection.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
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
      <Button label={saveLabel} variant="go" busy={busy} onPress={() => void save()} />
      <Button label="Back" variant="secondary" onPress={onBack} />
    </>
  );
}
