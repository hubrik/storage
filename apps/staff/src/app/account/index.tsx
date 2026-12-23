// My account: who I am here, the clock, and the way to my details, work and pay.
import { getStaffMember } from '@storage/api';
import { ROLE_LABELS, roleSchema } from '@storage/core';
import { router } from 'expo-router';
import { useCallback } from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ClockCard } from '@/components/clock-card';
import { Body, Button, Card, Heading, Row, Screen } from '@/components/primitives';
import { useLoad } from '@/lib/load';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function MyAccount() {
  const { profile } = useSession();
  const id = profile?.id;
  const { data: me } = useLoad(
    useCallback(async () => (id ? getStaffMember(supabase, id) : null), [id]),
  );
  if (!profile) return null;
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }}>
        <Screen>
          <Heading>My account</Heading>
          <Card>
            <Row label="Name" value={profile.full_name ?? 'Not set'} />
            <Row label="Email" value={profile.email ?? 'Not set'} />
            <Row label="Phone" value={profile.phone ?? 'Not set'} />
            <Row label="Role" value={ROLE_LABELS[roleSchema.parse(profile.role)]} />
            {me && <Row label="Site" value={me.site?.name ?? 'Any site'} />}
          </Card>
          <Button label="Edit my details" onPress={() => router.push('/account/details')} />
          <Button
            label="My work"
            variant="secondary"
            onPress={() => router.push('/account/work')}
          />
          <Button
            label="My hours and pay"
            variant="secondary"
            onPress={() => router.push('/account/pay')}
          />
          <ClockCard profileId={profile.id} />
          <Body muted>Your role and site are set by an admin.</Body>
          <Button label="Back" variant="secondary" onPress={() => router.back()} />
        </Screen>
      </ScrollView>
    </SafeAreaView>
  );
}
