// Add stuff, the plus in the tab bar. First where it is kept, since that decides the rest: at home they
// take the photos themselves, and what comes to us is picked up.
import { getMyOpenPickup, mayChangeOwnPlaces } from '@storage/api';
import { dayName, firstName } from '@storage/core';

import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { LinkRow } from '@/components/link-row';
import { Body, Button, Outcome } from '@/components/primitives';
import { ScreenTitle } from '@/components/screen-title';
import { SlidingScreen } from '@/components/slide-away';
import { WhoseThings } from '@/components/whose-things';

import { type } from '@/lib/fonts';
import { supabase } from '@/lib/supabase';
import { useTeams } from '@/lib/teams';
import { themedStyles, useColors } from '@/lib/theme';

type Ways = {
  for: string;
  /** They can add things to places of their own. */
  own: boolean;
  /** The day of the pickup that is booked already. */
  pickup?: { day: string; dropOff: boolean };
};

const PICKUP_STEPS = [
  'Pick a day and tap what you have.',
  'We come to your door, label each thing and take its photo.',
  'It shows up in My stuff, with where it is.',
];

export default function AddTab() {
  const colors = useColors();
  const styles = useStyles();
  const { ownerId, name: owner, team, canManage, everything } = useTeams().current;
  const [loaded, setLoaded] = useState<Ways>();
  const [failed, setFailed] = useState(false);
  // Someone who manages only some places does not see the owner's pickups, which have their address.
  const canPickup = canManage && everything;

  const load = useCallback(async () => {
    if (!ownerId || !canManage) return;
    setFailed(false);
    try {
      const [own, pickup] = await Promise.all([
        mayChangeOwnPlaces(supabase, ownerId),
        canPickup ? getMyOpenPickup(supabase, ownerId) : null,
      ]);
      setLoaded({
        for: ownerId,
        own,
        pickup: pickup ? { day: pickup.pickup_date, dropOff: !!pickup.window } : undefined,
      });
    } catch {
      setFailed(true);
    }
  }, [ownerId, canManage, canPickup]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const ways = loaded?.for === ownerId ? loaded : undefined;

  const toPickup = () => router.push('/book-pickup');
  const word = ways?.pickup?.dropOff ? 'drop-off' : 'pickup';
  const booked = ways?.pickup && `A ${word} is booked for ${dayName(ways.pickup.day)}.`;
  const more = ways?.pickup?.dropOff
    ? 'You can bring more along.'
    : 'The driver can add more at the door.';

  function content() {
    if (!canManage)
      return (
        <Body>
          {owner} lets you look at {team ? 'what the team has' : 'their things'}, but not add to it.
        </Body>
      );
    if (!ways)
      return failed ? (
        <>
          <Outcome text="Could not load this. Check your connection." />
          <Button label="Try again" variant="secondary" onPress={() => void load()} />
        </>
      ) : (
        <ActivityIndicator color={colors.green} />
      );
    if (ways.own)
      return (
        <>
          <Text accessibilityRole="header" style={styles.question}>
            Where will it be kept?
          </Text>
          <LinkRow
            icon="home"
            label={
              team
                ? 'At a place of the team'
                : owner
                  ? `At ${firstName(owner)}’s own place`
                  : 'At your own place'
            }
            detail="Pick the area, shelf or bin, then take a photo of each thing."
            onPress={() => router.push('/places/add')}
          />
          {canPickup && (
            <LinkRow
              icon="truck"
              label="In STOR.IST storage"
              detail={booked ? `${booked} ${more}` : 'We pick it up, label it and take the photos.'}
              onPress={toPickup}
            />
          )}
        </>
      );
    if (!canPickup)
      return <Body>You see only some of what {owner} has. They can book a pickup.</Body>;
    if (booked)
      return (
        <>
          <Body>
            {booked} {more}
          </Body>
          <Button label={`See the ${word}`} onPress={toPickup} />
        </>
      );
    return (
      <>
        <Text accessibilityRole="header" style={styles.question}>
          We pick it up
        </Text>
        {PICKUP_STEPS.map((step, i) => (
          <View key={step} style={styles.step}>
            <Text style={styles.number}>{i + 1}</Text>
            <Text style={styles.stepText}>{step}</Text>
          </View>
        ))}
        <Button label="Book a pickup" onPress={toPickup} />
      </>
    );
  }

  return (
    <SlidingScreen
      header={
        <>
          <ScreenTitle>Add stuff</ScreenTitle>
          <WhoseThings />
        </>
      }
    >
      {({ top, bottom, scroll }) => (
        <Animated.ScrollView
          {...scroll}
          contentContainerStyle={{
            paddingTop: top + 4,
            paddingHorizontal: 20,
            paddingBottom: bottom + 40,
            gap: 12,
          }}
        >
          {content()}
        </Animated.ScrollView>
      )}
    </SlidingScreen>
  );
}

const useStyles = themedStyles((colors) => ({
  question: {
    marginTop: 8,
    fontFamily: type.semibold,
    fontSize: 20,
    lineHeight: 26,
    color: colors.ink,
  },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  number: {
    width: 32,
    height: 32,
    borderRadius: 16,
    overflow: 'hidden',
    textAlign: 'center',
    lineHeight: 32,
    fontFamily: type.bold,
    fontSize: 15,
    color: colors.greenDark,
    backgroundColor: colors.greenTint,
  },
  stepText: {
    flex: 1,
    fontFamily: type.body,
    fontSize: 16,
    lineHeight: 23,
    color: colors.ink,
  },
}));
