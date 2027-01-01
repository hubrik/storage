// Everything that is left to do in their places: labels to add, and loose things to put away.
import { itemName, type MyItem } from '@storage/api';
import { placeLine } from '@storage/core';
import { touch } from '@storage/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, Text, View, type ScrollView } from 'react-native';
import { BackScreen, SectionTitle } from '@/components/back-screen';
import { CheckRow } from '@/components/check-row';
import { LinkRow } from '@/components/link-row';
import { Body, Button, Outcome } from '@/components/primitives';
import { PutAway } from '@/components/put-away';
import { type } from '@/lib/fonts';
import { labelKind, useOwnPlaces, type LabelTarget } from '@/lib/own-places';
import { tapped } from '@/lib/tap';
import { themedStyles } from '@/lib/theme';

export default function ToDoScreen() {
  const styles = useStyles();
  const own = useOwnPlaces();
  const { places, toDo, canThings, canChange } = own;
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  /** Choosing where the ticked ones go. */
  const [putting, setPutting] = useState(false);
  /** What was saved just now, by who comes here from adding things. */
  const { saved } = useLocalSearchParams<{ saved?: string }>();
  const [result, setResult] = useState<{ text: string; ok?: boolean } | undefined>(
    saved ? { text: saved, ok: true } : undefined,
  );

  // What was put away is no longer chosen.
  const chosen = toDo.things.filter((t) => ticked.has(t.id));
  const one = chosen.length === 1 ? chosen[0] : undefined;
  const rooms = [...new Set(toDo.things.map((t) => t.location?.id ?? null))].map((id) => ({
    id,
    name: id ? placeLine(places, id) : 'In no place',
    things: toDo.things.filter((t) => (t.location?.id ?? null) === id),
  }));

  const toTop = () => page.current?.scrollTo({ y: 0, animated: false });

  const label = (target: LabelTarget, name: string) =>
    router.push({
      pathname: '/places/scan',
      params: { kind: target.kind, target: target.id, name },
    });

  function tick(things: MyItem[], on: boolean) {
    tapped();
    setResult(undefined);
    setTicked((now) => {
      const next = new Set(now);
      for (const t of things) {
        if (on) next.add(t.id);
        else next.delete(t.id);
      }
      return next;
    });
  }

  if (putting && chosen.length > 0)
    return (
      <BackScreen
        ref={page}
        title={one ? `Where does ${itemName(one)} go?` : `Where do these ${chosen.length} go?`}
      >
        <PutAway
          things={chosen}
          own={own}
          onCancel={() => {
            setPutting(false);
            toTop();
          }}
          onDone={async (outcome) => {
            await own.reload();
            setPutting(false);
            setResult(outcome);
            if (outcome.ok) setTicked(new Set());
            toTop();
          }}
        />
      </BackScreen>
    );

  return (
    <BackScreen
      ref={page}
      title="To do"
      loading={own.loading}
      problem={own.problem}
      onReload={own.reload}
      footer={
        chosen.length > 0 && (
          <View style={styles.bar}>
            <Button
              label={`Choose where ${one ? 'it goes' : `these ${chosen.length} go`}`}
              onPress={() => {
                setResult(undefined);
                setPutting(true);
                toTop();
              }}
            />
            {one?.location && (
              <Button
                label="It stays there: give it a label"
                variant="secondary"
                onPress={() => label({ kind: 'item', id: one.id }, itemName(one))}
              />
            )}
          </View>
        )
      }
    >
      {result && <Outcome text={result.text} ok={result.ok} />}
      {toDo.labels.length + toDo.things.length === 0 && (
        <>
          <Body>Nothing to do. Every bin has a label, and everything is in its place.</Body>
          <Button label="Back to the places" onPress={() => router.dismissTo('/places')} />
        </>
      )}

      {toDo.labels.length > 0 && (
        <>
          <SectionTitle>{`Add labels to places (${toDo.labels.length})`}</SectionTitle>
          <Body muted>
            They work without one. To find things with a scan, stick a blank label on it, tap it
            here, and scan the label.
          </Body>
          {toDo.labels.map((p) => {
            return (
              <LinkRow
                key={p.id}
                photo={own.placePhoto(p)}
                label={p.name}
                detail={placeLine(places, p.parent_id)}
                onPress={() =>
                  canChange(p)
                    ? label({ kind: labelKind(p.kind), id: p.id }, p.name)
                    : router.push({ pathname: '/places/[id]', params: { id: p.id } })
                }
              />
            );
          })}
        </>
      )}

      {toDo.things.length > 0 && (
        <>
          <SectionTitle>{`Put things in places (${toDo.things.length})`}</SectionTitle>
          <Body muted>
            You have not said where these are yet.
            {canThings && ' Tap the ones that go together, then choose where.'}
          </Body>
          {rooms.map((room) => {
            const all = room.things.every((t) => ticked.has(t.id));
            return (
              <View key={room.id ?? 'none'} role="group" aria-label={room.name} style={styles.room}>
                <View style={styles.top}>
                  <Text style={styles.roomName}>{room.name}</Text>
                  {canThings && room.things.length > 1 && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${all ? 'Choose none' : `Choose all ${room.things.length}`}, ${room.name}`}
                      onPress={() => tick(room.things, !all)}
                      style={styles.all}
                    >
                      <Text style={styles.allText}>
                        {all ? 'Choose none' : `Choose all ${room.things.length}`}
                      </Text>
                    </Pressable>
                  )}
                </View>
                {room.things.map((t) =>
                  canThings ? (
                    <CheckRow
                      key={t.id}
                      photo={own.photoOf(t)}
                      label={itemName(t)}
                      on={ticked.has(t.id)}
                      onPress={() => tick([t], !ticked.has(t.id))}
                    />
                  ) : (
                    <LinkRow
                      key={t.id}
                      photo={own.photoOf(t)}
                      label={itemName(t)}
                      onPress={() => router.push({ pathname: '/item/[id]', params: { id: t.id } })}
                    />
                  ),
                )}
              </View>
            );
          })}
        </>
      )}
    </BackScreen>
  );
}

const useStyles = themedStyles((colors) => ({
  room: { gap: 8 },
  top: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  roomName: { flex: 1, fontFamily: type.semibold, fontSize: 15, lineHeight: 20, color: colors.ink },
  all: { minHeight: touch.min, justifyContent: 'center' },
  allText: {
    fontFamily: type.semibold,
    fontSize: 15,
    color: colors.ink,
    textDecorationLine: 'underline',
  },
  bar: {
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
  },
}));
