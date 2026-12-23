// Edit my own name, phone, personal details and emails.
import {
  getStaffMember,
  myDetailsSchema,
  staffDetailsSchema,
  updateMyDetails,
  updateStaffDetails,
  type Profile,
  type StaffMember,
} from '@storage/api';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AccountEmails } from '@/components/account-emails';
import { Body, Button, Field, Heading, Outcome, Screen, Subheading } from '@/components/primitives';
import { useLoad } from '@/lib/load';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function MyDetails() {
  const { profile, refreshProfile } = useSession();
  const id = profile?.id;
  const {
    data: me,
    error,
    reload,
  } = useLoad(useCallback(async () => (id ? getStaffMember(supabase, id) : null), [id]));
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Screen>
          <Heading>Edit my details</Heading>
          {profile && me && <DetailsForm profile={profile} me={me} onSaved={refreshProfile} />}
          {!me && !error && <Body muted>Loading…</Body>}
          {!me && error && (
            <>
              <Outcome text={error} />
              <Button label="Try again" variant="secondary" onPress={reload} />
            </>
          )}
          {profile && <AccountEmails profile={profile} onMainChanged={refreshProfile} />}
          <Button label="Back" variant="secondary" onPress={() => router.back()} />
        </Screen>
      </ScrollView>
    </SafeAreaView>
  );
}

function DetailsForm({
  profile,
  me,
  onSaved,
}: {
  profile: Profile;
  me: StaffMember;
  onSaved: () => Promise<void>;
}) {
  const [form, setForm] = useState({
    full_name: profile.full_name ?? '',
    phone: profile.phone ?? '',
    address: me.address ?? '',
    emergency_name: me.emergency_name ?? '',
    emergency_phone: me.emergency_phone ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ text: string; ok?: boolean } | null>(null);

  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChangeText: (text: string) => {
      setForm((f) => ({ ...f, [key]: text }));
      setOutcome(null);
    },
  });

  async function save() {
    const contact = myDetailsSchema.safeParse(form);
    if (!contact.success) return setOutcome({ text: contact.error.issues[0]!.message });
    const personal = staffDetailsSchema.safeParse(form);
    if (!personal.success) return setOutcome({ text: personal.error.issues[0]!.message });
    setBusy(true);
    setOutcome(null);
    try {
      await updateMyDetails(supabase, profile.id, form);
      await updateStaffDetails(supabase, profile.id, form);
      await onSaved();
      setOutcome({ text: 'Saved', ok: true });
    } catch (e) {
      setOutcome({ text: plainError(e, 'Could not save. Try again.') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Field
        label="Name"
        {...field('full_name')}
        maxLength={120}
        autoComplete="name"
        textContentType="name"
        autoCapitalize="words"
      />
      <Field
        label="Phone"
        {...field('phone')}
        maxLength={30}
        autoComplete="tel"
        textContentType="telephoneNumber"
        keyboardType="phone-pad"
      />
      <Field
        label="Home address"
        {...field('address')}
        maxLength={300}
        autoComplete="street-address"
        textContentType="fullStreetAddress"
      />
      <Subheading>In an emergency, call</Subheading>
      <Field
        label="Their name"
        {...field('emergency_name')}
        maxLength={120}
        autoCapitalize="words"
      />
      <Field
        label="Their phone"
        {...field('emergency_phone')}
        maxLength={30}
        keyboardType="phone-pad"
      />
      <Body muted>Only you and admins see your address and who to call.</Body>
      <Button label="Save my details" busy={busy} onPress={() => void save()} />
      {outcome && <Outcome {...outcome} />}
    </>
  );
}
