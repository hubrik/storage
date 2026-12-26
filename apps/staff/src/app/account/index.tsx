// My account: who I am here, the clock, and the way to my details, work and pay.
import { listSites, listTeamSites } from '@storage/api';
import { ROLE_LABELS, roleSchema } from '@storage/core';
import { router } from 'expo-router';
import { useCallback } from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ClockCard } from '@/components/clock-card';
import { Body, Button, Card, Heading, Row, Screen } from '@/components/primitives';
import { ThemeChoices } from '@/components/theme-choices';
import { useLoad } from '@/lib/load';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function MyAccount() {
  const { profile, secondStep } = useSession();
  const id = profile?.id;
  const { data: sites } = useLoad(
    useCallback(async () => {
      if (!id) return [];
      const [all, mine] = await Promise.all([listSites(supabase), listTeamSites(supabase)]);
      return all.filter((s) => mine.get(id)?.includes(s.id));
    }, [id]),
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
            {profile.role === 'admin' ? (
              <Row label="Sites" value="Every site" />
            ) : (
              sites && (
                <Row
                  label={sites.length > 1 ? 'Sites' : 'Site'}
                  value={sites.map((s) => s.name).join(', ') || 'None yet. Ask an admin.'}
                />
              )
            )}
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
          <Button
            label={
              secondStep === 'offered' ? 'Turn on a second sign-in step' : 'Second sign-in step'
            }
            variant="secondary"
            onPress={() => router.push('/second-step')}
          />
          <ClockCard profileId={profile.id} />
          <ThemeChoices />
          <Body muted>Your role and sites are set by an admin.</Body>
          <Button label="Back" variant="secondary" onPress={() => router.back()} />
        </Screen>
      </ScrollView>
    </SafeAreaView>
  );
}
