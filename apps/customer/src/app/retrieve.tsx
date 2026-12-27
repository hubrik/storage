// Collect things from our storage: which ones, and when. What has a time already is at the top.
import {
  bookCollection,
  collectAt,
  getMyBookings,
  getThingsToRetrieve,
  getVisitTimes,
  itemName,
  listMyItems,
  listSites,
  placeName,
  siteLabel,
  whoseTitle,
  type CollectionBooking,
  type CollectionSlot,
  type MyItem,
  type Site,
} from '@storage/api';
import { count, findThings, OFFICE_TZ, searchable, windowLabel } from '@storage/core';
import * as Crypto from 'expo-crypto';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { BackScreen, SectionTitle } from '@/components/back-screen';
import { CheckRow } from '@/components/check-row';
import { Confirm } from '@/components/confirm';
import { LinkRow } from '@/components/link-row';
import { Body, Button, Field, Outcome } from '@/components/primitives';
import { TimeChoices } from '@/components/time-choices';
import { WhoseThings } from '@/components/whose-things';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { useTeams } from '@/lib/teams';
import { useColors } from '@/lib/theme';

/** With more than this, there is a box to search in. */
const MANY = 10;

/** What went wrong, shown next to the part it is about. */
type Problem = { where: 'things' | 'time' | 'book'; text: string };
type Thing = {
  item: MyItem;
  siteId: string;
  name: string;
  place: string | null;
  find: ReturnType<typeof searchable>;
};
type Loaded = { things: Thing[]; booked: CollectionBooking[]; items: MyItem[]; sites: Site[] };

/** One for each person, so that nothing picked for one is booked for another. */
export default function RetrieveScreen() {
  return <Retrieve key={useTeams().current.key} />;
}

function Retrieve() {
  const colors = useColors();
  const { current } = useTeams();
  const { ownerId, name: owner, shared, canManage } = current;
  const [loaded, setLoaded] = useState<Loaded>();
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [words, setWords] = useState('');
  const [times, setTimes] = useState<{ siteId: string; slots: CollectionSlot[] }>();
  const [time, setTime] = useState<string>();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [notice, setNotice] = useState<string>();
  // One for this form, so that a second try after a lost answer does not book twice.
  const bookingId = useRef<string>(undefined);

  const load = useCallback(async () => {
    if (!ownerId) return;
    try {
      const [ready, items, bookings, sites] = await Promise.all([
        getThingsToRetrieve(supabase, ownerId),
        listMyItems(supabase, ownerId),
        getMyBookings(supabase),
        listSites(supabase),
      ]);
      const at = new Map(ready.map((r) => [r.item_id, r.site_id]));
      const things = items
        .flatMap((item): Thing[] => {
          const siteId = at.get(item.id);
          if (!siteId || (shared !== undefined && item.shared !== shared)) return [];
          const [name, place] = [itemName(item), placeName(item)];
          return [{ item, siteId, name, place, find: searchable([name, place]) }];
        })
        // What is in one bin stays together.
        .sort(
          (a, b) =>
            a.siteId.localeCompare(b.siteId) ||
            (a.place ?? '').localeCompare(b.place ?? '', 'en', { numeric: true }) ||
            a.name.localeCompare(b.name),
        );
      setLoaded({
        things,
        items,
        sites,
        booked: bookings.filter((b) => b.items.some((i) => items.some((m) => m.id === i.item_id))),
      });
      setChosen((now) => now.filter((id) => at.has(id)));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [ownerId, shared]);
  // Again on coming back from a thing, where its time can be changed.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const { things = [], booked = [], items = [], sites = [] } = loaded ?? {};
  const picked = things.filter((t) => chosen.includes(t.item.id));
  // One visit is to one place. Until something is chosen, the times of the first one show.
  const siteId = (picked[0] ?? things[0])?.siteId;
  const site = sites.find((s) => s.id === siteId);
  const several = things.some((t) => t.siteId !== things[0]?.siteId);

  const loadTimes = useCallback(async (at: string) => {
    try {
      const slots = await getVisitTimes(supabase, at);
      setTimes({ siteId: at, slots });
      setTime((now) => (slots.some((s) => s.id === now && s.spots_left > 0) ? now : undefined));
    } catch {
      setProblem({ where: 'time', text: 'Could not load the times. Open this again.' });
    }
  }, []);
  useEffect(() => {
    if (!siteId) return;
    const t = setTimeout(() => void loadTimes(siteId), 0);
    return () => clearTimeout(t);
  }, [siteId, loadTimes]);
  const slots = times && times.siteId === siteId ? times.slots : undefined;
  const slot = slots?.find((s) => s.id === time);
  const clock = (id?: string) => sites.find((s) => s.id === id)?.timezone ?? OFFICE_TZ;

  const solved = (where: Problem['where']) =>
    setProblem((was) => (was?.where === where ? undefined : was));
  const problemAt = (where: Problem['where']) =>
    problem?.where === where && <Outcome text={problem.text} />;

  function toggle(one: Thing) {
    solved('things');
    setAsking(false);
    setChosen((now) =>
      now.includes(one.item.id)
        ? now.filter((id) => id !== one.item.id)
        : [
            ...now.filter((id) => things.find((t) => t.item.id === id)?.siteId === one.siteId),
            one.item.id,
          ],
    );
  }

  function check() {
    setNotice(undefined);
    if (picked.length === 0) return setProblem({ where: 'things', text: 'Pick at least one.' });
    if (!slot) return setProblem({ where: 'time', text: 'Pick a time.' });
    setProblem(undefined);
    setAsking(true);
  }

  async function book(at: CollectionSlot) {
    setBusy(true);
    setProblem(undefined);
    bookingId.current ??= Crypto.randomUUID();
    try {
      await bookCollection(supabase, {
        bookingId: bookingId.current,
        windowId: at.id,
        itemIds: picked.map((t) => t.item.id),
      });
      bookingId.current = undefined;
      setNotice(`Booked for ${windowLabel(at, clock(siteId))}.`);
      setChosen([]);
      setTime(undefined);
      setWords('');
      await load();
    } catch (e) {
      setProblem({
        where: 'book',
        text: plainError(e, 'Check what you picked and try again.'),
      });
    } finally {
      setBusy(false);
      setAsking(false);
      if (siteId) void loadTimes(siteId);
    }
  }

  const shown = findThings(words, things).found;
  const forSale = picked.filter((t) => t.item.status === 'for_sale').length;

  return (
    <BackScreen
      title={
        current.team || owner
          ? `Retrieve ${whoseTitle(current, 'things').replace('Our', 'our')}`
          : 'Retrieve your things'
      }
      loading={!loaded && !failed}
      problem={!loaded && failed ? 'Could not load this. Check your connection.' : undefined}
      onReload={load}
    >
      <WhoseThings />
      {notice && <Outcome ok text={notice} />}
      {booked.length > 0 && (
        <>
          <SectionTitle>Booked</SectionTitle>
          <Body muted>
            We have these ready for you. Tap one to change the time, or to keep it stored.
          </Body>
          {booked.map((b) => (
            <View key={b.id} style={{ gap: 8 }}>
              <Body>
                {windowLabel(b.window, clock(b.window.site_id))}
                {collectAt(sites.find((s) => s.id === b.window.site_id) ?? null)}
              </Body>
              {b.items.map(({ item_id }) => {
                const item = items.find((i) => i.id === item_id);
                return (
                  item && (
                    <LinkRow
                      key={item_id}
                      icon="box"
                      label={itemName(item)}
                      onPress={() =>
                        router.push({ pathname: '/item/[id]', params: { id: item_id } })
                      }
                    />
                  )
                );
              })}
            </View>
          ))}
        </>
      )}
      {!canManage ? (
        booked.length === 0 && <Body>No time is booked. {owner} can book one.</Body>
      ) : things.length === 0 ? (
        <Body>
          {booked.length > 0
            ? `Nothing else of ${owner ? 'theirs' : 'yours'} is in our storage to collect.`
            : `Nothing of ${owner ? 'theirs' : 'yours'} is in our storage to collect right now.`}
        </Body>
      ) : (
        <>
          <Body>Pick what you want back and when you come. We have it ready for you.</Body>
          <SectionTitle>What would you like back?</SectionTitle>
          {things.length > MANY && (
            <Field
              label="Search these"
              value={words}
              onChangeText={setWords}
              placeholder="Skis, or Bin B-09"
              autoCorrect={false}
            />
          )}
          {shown.length === 0 && <Body muted>Nothing here is called that.</Body>}
          {shown.map((t, i) => {
            const at = sites.find((s) => s.id === t.siteId);
            return (
              <View key={t.item.id} style={{ gap: 8 }}>
                {several && at && shown[i - 1]?.siteId !== t.siteId && (
                  <Body muted>{siteLabel(at, sites)}</Body>
                )}
                <CheckRow
                  label={t.name}
                  detail={
                    [t.place, t.item.status === 'for_sale' && 'for sale']
                      .filter(Boolean)
                      .join(', ') || undefined
                  }
                  on={chosen.includes(t.item.id)}
                  onPress={() => toggle(t)}
                />
              </View>
            );
          })}
          {problemAt('things')}

          <SectionTitle>When do you come?</SectionTitle>
          {!!site?.address && <Body muted>You collect it{collectAt(site)}.</Body>}
          {slots ? (
            <TimeChoices
              slots={slots}
              timeZone={clock(siteId)}
              value={time}
              onChange={(id) => {
                setTime(id);
                setAsking(false);
                solved('time');
              }}
              none="No times are open right now. Check again soon, or have a bin delivered."
            />
          ) : (
            problem?.where !== 'time' && <ActivityIndicator color={colors.green} />
          )}
          {problemAt('time')}
          {problemAt('book')}
          {asking && slot ? (
            <Confirm
              question={`Collect ${picked.length === 1 ? picked[0]!.name : count(picked.length, 'thing')} ${windowLabel(slot, clock(siteId))}?`}
              detail={`${forSale > 0 ? 'What is for sale comes off sale. ' : ''}Until we have it ready, you can still keep it stored.`}
              yes="Yes, book it"
              no="Not yet"
              busy={busy}
              onYes={() => void book(slot)}
              onNo={() => setAsking(false)}
            />
          ) : (
            <Button
              label={
                picked.length === 0
                  ? 'Pick what you want first'
                  : `Collect ${count(picked.length, 'thing')}`
              }
              onPress={check}
            />
          )}
        </>
      )}
    </BackScreen>
  );
}
