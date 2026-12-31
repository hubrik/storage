import { ROLE_LABELS, isStaffRole, roleSchema } from '@storage/core';
import { router } from 'expo-router';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ClockCard } from '@/components/clock-card';
import { Logo } from '@/components/logo';
import { Body, Button, Screen } from '@/components/primitives';
import { SyncBanner } from '@/components/sync-banner';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function Home() {
  const { profile, session } = useSession();
  const parsed = profile ? roleSchema.safeParse(profile.role) : null;
  const role = parsed?.success ? parsed.data : null;
  const canIntake = role === 'staff' || role === 'admin';
  const canDrive = canIntake || role === 'driver';
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }}>
        <Screen>
          <Logo label="STOR.IST Staff" />
          <Body muted>
            {profile?.full_name ?? session?.user.email} · {role ? ROLE_LABELS[role] : '…'}
          </Body>
          {role && !isStaffRole(role) && (
            <Body>This app is for the STOR.IST team. Use the STOR.IST app to see your things.</Body>
          )}
          {canDrive && <SyncBanner />}
          {canDrive && profile && <ClockCard profileId={profile.id} />}
          {role === 'driver' && (
            <>
              <Button
                label="Today's pickups"
                variant="go"
                onPress={() => router.push('/pickups')}
              />
              <Button label="Deliveries" variant="go" onPress={() => router.push('/deliveries')} />
            </>
          )}
          {canIntake && (
            <>
              <Button label="Start intake" variant="go" onPress={() => router.push('/intake')} />
              <Button label="Add things from photos" onPress={() => router.push('/add')} />
              <Button label="Receive a pickup" onPress={() => router.push('/receive')} />
              <Button label="Pick list" onPress={() => router.push('/pick')} />
              <Button label="Hand over" onPress={() => router.push('/handover')} />
              <Button
                label="Today's pickups and drop-offs"
                variant="secondary"
                onPress={() => router.push('/pickups')}
              />
              <Button
                label="Deliveries"
                variant="secondary"
                onPress={() => router.push('/deliveries')}
              />
              <Button
                label="Label a bin or locker"
                variant="secondary"
                onPress={() => router.push('/label-place')}
              />
              <Button
                label="Look up a label"
                variant="secondary"
                onPress={() => router.push('/lookup')}
              />
            </>
          )}
          {canDrive && (
            <Button
              label="My account"
              variant="secondary"
              onPress={() => router.push('/account')}
            />
          )}
          <Button
            label="Sign out"
            variant="secondary"
            onPress={() => void supabase.auth.signOut()}
          />
        </Screen>
      </ScrollView>
    </SafeAreaView>
  );
}
