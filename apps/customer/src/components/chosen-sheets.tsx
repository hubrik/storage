// For several things chosen on My stuff: where they go, who they are given to, and their tags.
import {
  giveDetail,
  givesHowMany,
  giveThings,
  itemName,
  listPlacesForThings,
  listThingsGoTo,
  moveChosenThings,
  pickupOwnThings,
  tagsOf,
  tagThings,
  type MyItem,
  type PlaceForThing,
  type ThingsGoTo,
} from '@storage/api';
import { count, type ThingTag } from '@storage/core';
import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SectionTitle } from '@/components/back-screen';
import { Confirm } from '@/components/confirm';
import { LinkRow } from '@/components/link-row';
import { PlacesForThing } from '@/components/place-choices';
import { Body, Button, Outcome } from '@/components/primitives';
import { CloseButton } from '@/components/stuff-sheets';
import { ThingTags } from '@/components/thing-tags';
import { ToStorage } from '@/components/to-storage';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { themedStyles, useColors } from '@/lib/theme';

/** "Lamp", "3 things" */
const nameOf = (items: MyItem[]) =>
  items.length === 1 ? itemName(items[0]!) : count(items.length, 'thing');

function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
          <View style={styles.top}>
            <Text accessibilityRole="header" style={styles.title}>
              {title}
            </Text>
            <CloseButton onPress={onClose} />
          </View>
          {children}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

/** What to choose from, asked for when the sheet opens, and doing something with the choice. */
function useSheet<T>(load: () => Promise<T>) {
  const [loaded, setLoaded] = useState<T>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let gone = false;
    load()
      .then((l) => !gone && setLoaded(l))
      .catch((e: unknown) => !gone && setProblem(plainError(e)));
    return () => {
      gone = true;
    };
    // Once: the things do not change while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run(action: () => Promise<void>, done: () => void) {
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    try {
      await action();
      done();
    } catch (e) {
      setProblem(plainError(e));
      setBusy(false);
    }
  }
  return { loaded, busy, problem, run };
}

export function MoveSheet({
  items,
  toStore,
  onClose,
  onDone,
}: {
  items: MyItem[];
  /** Those they may send to our storage too. */
  toStore: MyItem[];
  onClose: () => void;
  /** With what to say, and whether there is a pickup to book now. */
  onDone: (text: string, pickup?: boolean) => void;
}) {
  const colors = useColors();
  const ids = items.map((i) => i.id);
  const { loaded, busy, problem, run } = useSheet<PlaceForThing[]>(() =>
    listPlacesForThings(supabase, ids),
  );
  const one = items.length === 1;
  const places = new Set(items.map((i) => i.location?.id ?? null));
  const listed = toStore.length > 0 && toStore.every((i) => i.to_storage_at);
  const what = toStore.length === items.length ? (one ? 'it' : 'them') : nameOf(toStore);
  // Each account has a list of its own.
  const list = new Set(toStore.map((i) => i.owner_id)).size > 1 ? 'its owner’s' : 'your';

  return (
    <Sheet title={`Move ${nameOf(items)}`} onClose={onClose}>
      {problem && <Outcome text={problem} />}
      {busy && <ActivityIndicator color={colors.green} />}
      {toStore.length > 0 && (
        <ToStorage
          detail={`Puts ${what} on ${list} pickup list.`}
          on={listed}
          busy={busy}
          onChange={(on) =>
            void run(
              () =>
                pickupOwnThings(
                  supabase,
                  toStore.map((i) => i.id),
                  on,
                ),
              () =>
                onDone(
                  `${nameOf(toStore)} ${toStore.length === 1 ? 'is' : 'are'} ${on ? 'on' : 'off'} ${list} pickup list.`,
                  on,
                ),
            )
          }
        />
      )}
      <SectionTitle>To another place at home</SectionTitle>
      {loaded ? (
        <PlacesForThing
          places={loaded}
          thing={{
            // Not to where they all are already.
            location_id: places.size === 1 ? [...places][0]! : null,
            oversized: items.some((i) => i.size_category === 'oversized'),
          }}
          busy={busy}
          onPick={(to) =>
            void run(
              () => moveChosenThings(supabase, ids, to.id),
              () => onDone(`${nameOf(items)} ${one ? 'is' : 'are'} in ${to.name} now.`),
            )
          }
        />
      ) : (
        !problem && <ActivityIndicator color={colors.green} />
      )}
    </Sheet>
  );
}

export function GiveSheet({
  items,
  userId,
  onClose,
  onDone,
}: {
  items: MyItem[];
  userId: string;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const colors = useColors();
  const { loaded, busy, problem, run } = useSheet<ThingsGoTo[]>(() =>
    listThingsGoTo(
      supabase,
      items.map((i) => i.id),
    ),
  );
  const [to, setTo] = useState<ThingsGoTo>();
  const going = items.filter((i) => to?.item_ids.includes(i.id));
  const many = going.length > 1;

  return (
    <Sheet title="Change ownership" onClose={onClose}>
      {problem && <Outcome text={problem} />}
      {!loaded && !problem && <ActivityIndicator color={colors.green} />}
      {loaded?.length === 0 && (
        <>
          <Body>There is nobody to give {items.length === 1 ? 'it' : 'them'} to yet.</Body>
          <LinkRow
            icon="people"
            label="Your team"
            detail="Invite family or others first"
            onPress={() => {
              onClose();
              router.push('/team');
            }}
          />
        </>
      )}
      {loaded && loaded.length > 0 && !to && (
        <>
          <Body muted>Who should own {nameOf(items)}?</Body>
          {loaded.map((g) => {
            const some = givesHowMany(g, items.length);
            const label = g.whose ?? 'Me';
            return g.item_ids.length === 0 ? (
              <Body key={`${g.owner_id} ${g.shared}`} muted>
                {`${label}: ${some}`}
              </Body>
            ) : (
              <LinkRow
                key={`${g.owner_id} ${g.shared}`}
                icon={g.shared ? 'people' : 'person'}
                label={label}
                detail={some}
                onPress={() => setTo(g)}
              />
            );
          })}
        </>
      )}
      {to && (
        <Confirm
          question={
            to.whose === null
              ? `Make ${nameOf(going)} yours?`
              : `Give ${nameOf(going)} to ${to.whose}?`
          }
          detail={giveDetail(to, userId, many)}
          yes={
            to.whose === null
              ? `Yes, make ${many ? 'them' : 'it'} mine`
              : `Yes, give ${many ? 'them' : 'it'}`
          }
          no="Choose someone else"
          busy={busy}
          onYes={() =>
            void run(
              () => giveThings(supabase, to.item_ids, to),
              () =>
                onDone(
                  to.whose === null
                    ? `${nameOf(going)} ${many ? 'are' : 'is'} yours now.`
                    : `${nameOf(going)} ${many ? 'belong' : 'belongs'} to ${to.whose} now.`,
                ),
            )
          }
          onNo={() => setTo(undefined)}
        />
      )}
    </Sheet>
  );
}

/** On is on all of them. One that only some have says how many, until it is tapped. */
export function TagSheet({
  items,
  onClose,
  onDone,
}: {
  items: MyItem[];
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const { busy, problem, run } = useSheet(() => Promise.resolve(true));
  const [changes, setChanges] = useState<Partial<Record<ThingTag, boolean>>>({});
  const now = tagsOf(items);
  const isOn = ({ tag, all }: (typeof now)[number]) => changes[tag] ?? all;
  const changed = (to: boolean) => now.flatMap(({ tag }) => (changes[tag] === to ? [tag] : []));
  const one = items.length === 1;

  return (
    <Sheet title={`Tag ${nameOf(items)}`} onClose={onClose}>
      {problem && <Outcome text={problem} />}
      <ThingTags
        on={now.filter(isOn).map((t) => t.tag)}
        counts={Object.fromEntries(
          now.map((t) => [t.tag, t.all || t.tag in changes ? 0 : t.count]),
        )}
        onToggle={(tag) => {
          const was = now.find((t) => t.tag === tag);
          if (was) setChanges((c) => ({ ...c, [tag]: !isOn(was) }));
        }}
      />
      <Button
        label="Save"
        busy={busy}
        onPress={() =>
          Object.keys(changes).length === 0
            ? onClose()
            : void run(
                () =>
                  tagThings(
                    supabase,
                    items.map((i) => i.id),
                    { add: changed(true), remove: changed(false) },
                  ),
                () =>
                  onDone(
                    `The tags of ${one ? nameOf(items) : `${items.length} things`} are saved.`,
                  ),
              )
        }
      />
    </Sheet>
  );
}

const useStyles = themedStyles((colors) => ({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: {
    flex: 1,
    fontFamily: type.heading,
    fontSize: 22,
    lineHeight: 28,
    color: colors.ink,
  },
}));
