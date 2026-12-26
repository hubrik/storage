import { myDetailsSchema, updateMyDetails } from '@storage/api';

import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AccountEmails } from '@/components/account-emails';
import { Button, Field, Heading, Outcome } from '@/components/primitives';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';

export default function EditAccount() {
  const colors = useColors();
  const { profile, refreshProfile } = useSession();
  const [name, setName] = useState(profile?.full_name ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ text: string; ok?: boolean } | null>(null);

  async function save() {
    if (!profile)
      return setOutcome({ text: 'Could not load your account. Close this and try again.' });
    const details = { full_name: name, phone };
    const checked = myDetailsSchema.safeParse(details);
    if (!checked.success) return setOutcome({ text: checked.error.issues[0]!.message });
    setBusy(true);
    setOutcome(null);
    try {
      await updateMyDetails(supabase, profile.id, details);
      await refreshProfile();
      setOutcome({ text: 'Saved', ok: true });
    } catch (e) {
      setOutcome({ text: plainError(e, 'Could not save. Try again.') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView
        contentContainerStyle={{ padding: 24, gap: 16 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Heading>Edit your account</Heading>
        <Field
          label="Name"
          value={name}
          onChangeText={(t) => {
            setName(t);
            setOutcome(null);
          }}
          maxLength={120}
          autoComplete="name"
          textContentType="name"
          autoCapitalize="words"
        />
        <Field
          label="Phone (the driver may call you)"
          value={phone}
          onChangeText={(t) => {
            setPhone(t);
            setOutcome(null);
          }}
          maxLength={30}
          autoComplete="tel"
          textContentType="telephoneNumber"
          keyboardType="phone-pad"
        />
        <Button label="Save name and phone" busy={busy} onPress={() => void save()} />
        {outcome && <Outcome {...outcome} />}
        {profile && <AccountEmails profile={profile} onMainChanged={refreshProfile} />}
        <Button label="Close" variant="secondary" onPress={() => router.back()} />
      </ScrollView>
    </SafeAreaView>
  );
}
