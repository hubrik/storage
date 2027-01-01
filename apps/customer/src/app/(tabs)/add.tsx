// The camera in the tab bar. A label opens what it is on, or goes on something when it is new. A photo of
// anything else is a new thing. First the things, then where they go: a place of their own, or our storage. The list stays here until it is saved or booked, also while they look at another tab.
import { getMyOpenPickup } from '@storage/api';
import { dayName } from '@storage/core';
import { touch } from '@storage/ui';

import { router, useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { LineIcon } from '@/components/line-icon';
import { LinkRow } from '@/components/link-row';
import { Body, Button, Outcome } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { ScreenTitle } from '@/components/screen-title';
import { SlidingScreen } from '@/components/slide-away';
import { SnapList } from '@/components/snap-list';
import { WhereTo } from '@/components/where-to';
import { WhoseThings } from '@/components/whose-things';

import { type } from '@/lib/fonts';
import { behindLabel } from '@/lib/labels';
import { labelError, placesOn } from '@/lib/own-places';
import { useSession } from '@/lib/session';
import { useSnaps } from '@/lib/snaps';
import { supabase } from '@/lib/supabase';
import { useTeams } from '@/lib/teams';
import { themedStyles, useColors } from '@/lib/theme';
import { setToBook } from '@/lib/to-book';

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
  const { key, ownerId, name: owner, team, canManage, everything } = useTeams().current;
  const { profile, open } = useSession();
  const ai = profile?.ai_allowed === true;
  const snaps = useSnaps(ai);
  const { rows, pending } = snaps;
  const listed = rows.length + pending;
  const [choosing, setChoosing] = useState(false);
  const [loaded, setLoaded] = useState<Ways>();
  const [failed, setFailed] = useState(false);
  // Someone who manages only some places does not see the owner's pickups, which have their address.
  // Nor does anyone see one before our storage is open to them.
  const canPickup = canManage && everything && open.storage;

  const load = useCallback(async () => {
    if (!ownerId || !canManage) return;
    setFailed(false);
    try {
      const [own, pickup] = await Promise.all([
        placesOn(ownerId, owner === null),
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
  }, [ownerId, owner, canManage, canPickup]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const ways = loaded?.for === ownerId ? loaded : undefined;

  const navigation = useNavigation();
  const [looking, setLooking] = useState(false);
  const [labelProblem, setLabelProblem] = useState<string>();
  async function readLabel(code: string) {
    setLooking(true);
    setLabelProblem(undefined);
    try {
      const behind = await behindLabel(code);
      // They went to another tab in the meantime.
      if (!navigation.isFocused()) return;
      if ('open' in behind) router.push(behind.open);
      else if ('blank' in behind)
        router.push({ pathname: '/places/scan', params: { blank: code } });
      else setLabelProblem(behind.problem);
    } catch (e) {
      setLabelProblem(labelError(e));
    } finally {
      setLooking(false);
    }
  }
  /** For who cannot add things here: labels only. */
  const scanner = (
    <>
      <Scanner prompt="Point at a label" busy={looking} onScan={(code) => void readLabel(code)} />
      {labelProblem && <Outcome text={labelProblem} />}
    </>
  );

  const toPickup = () => router.push('/book-pickup');
  const word = ways?.pickup?.dropOff ? 'drop-off' : 'pickup';
  const booked = ways?.pickup && `A ${word} is booked for ${dayName(ways.pickup.day)}.`;
  const more = ways?.pickup?.dropOff
    ? 'You can bring more along.'
    : 'The driver can add more at the door.';

  function next() {
    // A name that is still being found can wait until the place is chosen.
    if (rows.some((r) => !r.naming && !r.title.trim()))
      return snaps.setProblem('Give each thing a name, or take it off the list.');
    snaps.setProblem(undefined);
    setChoosing(true);
  }

  function toStorage() {
    // One pickup at a time. The driver, or whoever takes in what they bring, can add to it.
    if (ways?.pickup) return toPickup();
    setToBook({
      things: rows.map((r) => ({
        id: r.id,
        title: r.title.trim(),
        // Only read from a photo. Otherwise the driver says how big it is.
        size: r.picture && !r.nameless ? r.size : undefined,
      })),
      booked: (ids) => {
        setChoosing(false);
        return snaps.booked(ids);
      },
    });
    router.push({ pathname: '/book-pickup', params: { from: 'add' } });
  }

  function content() {
    if (!canManage)
      return (
        <>
          {scanner}
          <Body>
            {owner} lets you look at {team ? 'what the team has' : 'their things'}, but not add to
            it.
          </Body>
        </>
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
    if (ways.own && choosing)
      return (
        <>
          {/* Once they are saved, only their photos can still be missing. */}
          {!rows.some((r) => r.added) && (
            <Pressable
              accessibilityRole="button"
              onPress={() => setChoosing(false)}
              style={styles.back}
            >
              <LineIcon name="back" />
              <Text style={styles.backText}>Back to the list</Text>
            </Pressable>
          )}
          <Text accessibilityRole="header" style={styles.question}>
            {listed === 1 ? 'Where will it go?' : `Where will these ${listed} go?`}
          </Text>
          <WhereTo
            key={key}
            snaps={snaps}
            storage={
              canPickup
                ? ways.pickup
                  ? `${booked} ${ways.pickup.dropOff ? 'Bring these along.' : 'Show the driver these at the door.'}`
                  : 'Pick a day, and we come and get them.'
                : undefined
            }
            onBack={() => setChoosing(false)}
            onStorage={toStorage}
            onPlaced={(place, things) => {
              setChoosing(false);
              const saved = `Saved. ${things} in ${place.name} now.`;
              // Only "at home" so far: they can say where in it.
              if (place.kind === 'site')
                router.push({
                  pathname: '/places/to-do',
                  params: { saved: `${saved} Say where in it below, or leave that for later.` },
                });
              else router.push({ pathname: '/places/[id]', params: { id: place.id, saved } });
            }}
          />
        </>
      );
    if (ways.own)
      return (
        <>
          <SnapList
            snaps={{
              ...snaps,
              snap: (shot) => {
                setLabelProblem(undefined);
                snaps.snap(shot);
              },
            }}
            ai={ai}
            labels={{
              onRead: (code) => void readLabel(code),
              busy: looking,
              problem: labelProblem,
            }}
          >
            <Button
              label={`Choose where ${listed === 1 ? 'it goes' : `all ${listed} go`}`}
              onPress={next}
            />
          </SnapList>
          <Body muted>
            {ai
              ? 'One photo of each thing. Keep going: the names fill in by themselves. Then choose where they go.'
              : 'One photo of each thing, and type its name. Then choose where they go.'}
          </Body>
          {listed === 0 && canPickup && (
            <LinkRow
              icon="truck"
              label="Skip the list, we pick it up"
              detail={booked ? `${booked} ${more}` : 'We label each thing and take the photos.'}
              onPress={toPickup}
            />
          )}
        </>
      );
    if (!canPickup)
      return (
        <>
          {scanner}
          <Body>
            {owner
              ? `You see only some of what ${owner} has. They can book a pickup.`
              : 'Adding things is switched off for your account. Ask us about it.'}
          </Body>
        </>
      );
    if (booked)
      return (
        <>
          {scanner}
          <Body>
            {booked} {more}
          </Body>
          <Button label={`See the ${word}`} onPress={toPickup} />
        </>
      );
    return (
      <>
        {scanner}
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
          <ScreenTitle>{choosing ? 'Add stuff' : 'Camera'}</ScreenTitle>
          <WhoseThings />
        </>
      }
    >
      {({ top, bottom, scroll }) => (
        <Animated.ScrollView
          // Each step starts at the top.
          key={choosing ? 'where' : 'what'}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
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
  back: {
    alignSelf: 'flex-start',
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingRight: 12,
  },
  backText: { fontFamily: type.semibold, fontSize: 16, color: colors.ink },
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
