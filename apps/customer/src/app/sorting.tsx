// What the AI could not place, with its best guesses as buttons; what it sorted last, to keep or take
// back; and a way to ask for the rest.
import {
  canDelete,
  categoryName,
  closeSort,
  guessChoices,
  itemName,
  listPhoto,
  setItemCategory,
  sortMyThings,
  sortNews,
  whoseTitle,
  type Category,
  type MyItem,
} from '@storage/api';
import { radii, touch } from '@storage/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { AiQuestion } from '@/components/ai-help';
import { BackScreen, SectionTitle } from '@/components/back-screen';
import { CategoryField } from '@/components/category-field';
import { Confirm } from '@/components/confirm';
import { DeleteThing } from '@/components/delete-thing';
import { Body, Button, Outcome } from '@/components/primitives';
import { Pill } from '@/components/shop-filters';
import { ThingPhoto, type Photo } from '@/components/thing-photo';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { useStuff } from '@/lib/stuff';
import { supabase } from '@/lib/supabase';
import { tapped } from '@/lib/tap';
import { themedStyles, useColors } from '@/lib/theme';

const LOOK_AGAIN_MS = 15_000;
const count = (n: number) => `${n} ${n === 1 ? 'thing' : 'things'}`;
const openThing = (id: string) => router.push({ pathname: '/item/[id]', params: { id } });

export default function SortingScreen() {
  const styles = useStyles();
  /** Whose account it is about. Left out: their own. */
  const { of: ownerId } = useLocalSearchParams<{ of?: string }>();
  const { items, photos, categories, accounts, loading, error, reload } = useStuff();
  const account = accounts.find((a) => a.of.ownerId === ownerId) ?? accounts[0];
  const sorting = account?.sorting;
  // Gone at once when a button is pressed: the list itself comes a moment later.
  const [filed, setFiled] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [listed, setListed] = useState(false);
  const [problem, setProblem] = useState<string>();

  const news =
    sorting &&
    sortNews(
      sorting,
      items.filter((i) => i.owner_id === account.of.ownerId),
    );
  const waiting = news?.waiting ?? 0;
  useEffect(() => {
    if (waiting === 0) return;
    const t = setInterval(() => void reload(), LOOK_AGAIN_MS);
    return () => clearInterval(t);
  }, [waiting, reload]);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setProblem(undefined);
    try {
      await work();
      await reload();
    } catch (e) {
      setProblem(plainError(e));
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }

  async function file(id: string, category: string, kind: string | null) {
    setFiled((all) => [...all, id]);
    setProblem(undefined);
    try {
      await setItemCategory(supabase, id, category, kind);
      void reload();
    } catch (e) {
      setFiled((all) => all.filter((x) => x !== id));
      setProblem(plainError(e));
    }
  }

  const toCheck = (news?.toCheck ?? []).filter((i) => !filed.includes(i.id));
  const sorted = news?.sorted ?? [];
  const unsorted = news?.unsorted ?? 0;
  const sortId = sorting?.sort_id;
  return (
    <BackScreen
      title={toCheck.length > 0 ? 'Check these' : 'Sorting with AI'}
      detail={
        toCheck.length > 0
          ? `The AI could not place ${toCheck.length === 1 ? 'this one' : `these ${toCheck.length}`}. Tap where ${toCheck.length === 1 ? 'it' : 'each'} belongs. What you choose, it never changes. Delete what you do not need.`
          : account?.of.name
            ? whoseTitle({ name: account.of.name, team: null }, 'stuff')
            : undefined
      }
      loading={loading || (!sorting && !error)}
      problem={error}
      onReload={reload}
    >
      {waiting > 0 && (
        <Text role="status" style={styles.busy}>
          Sorting {count(waiting)} now. It takes a few minutes, and you do not have to wait here.
        </Text>
      )}
      {problem && <Outcome text={problem} />}
      {toCheck.map((item) => {
        const path = listPhoto(item);
        const url = path && photos[path];
        return (
          <Check
            key={item.id}
            item={item}
            photo={url ? { url, path } : undefined}
            categories={categories}
            onFile={(category, kind) => void file(item.id, category, kind)}
            onDeleted={() => {
              setFiled((all) => [...all, item.id]);
              void reload();
            }}
          />
        );
      })}
      {sorted.length > 0 && sortId && (
        <>
          <SectionTitle>{`The AI sorted ${count(sorted.length)}`}</SectionTitle>
          <Pressable
            accessibilityRole="button"
            aria-expanded={listed}
            onPress={() => setListed(!listed)}
            style={styles.link}
          >
            <Text style={styles.linkText}>{listed ? 'Hide the list' : 'See what went where'}</Text>
          </Pressable>
          {listed && (
            <View style={styles.list}>
              {sorted.map((i) => (
                <Pressable
                  key={i.id}
                  accessibilityRole="button"
                  onPress={() => openThing(i.id)}
                  style={styles.line}
                >
                  <Text style={styles.lineName}>{itemName(i)}</Text>
                  <Text style={styles.small}>{categoryName(categories, i.category, i.kind)}</Text>
                </Pressable>
              ))}
            </View>
          )}
          {asking ? (
            <Confirm
              question={`Undo sorting ${count(sorted.length)}?`}
              detail="They will have no category again. What you chose yourself stays."
              yes="Yes, undo it"
              no="Leave it"
              busy={busy}
              onYes={() => void run(() => closeSort(supabase, sortId, true))}
              onNo={() => setAsking(false)}
            />
          ) : (
            <>
              <Button
                label="Looks good"
                busy={busy}
                onPress={() => void run(() => closeSort(supabase, sortId, false))}
              />
              <Button label="Undo" variant="secondary" onPress={() => setAsking(true)} />
            </>
          )}
        </>
      )}
      {sorting?.ask && <AiQuestion onAnswered={reload} />}
      {unsorted > 0 && account && (
        <>
          <Body>
            {count(unsorted)} {unsorted === 1 ? 'has' : 'have'} no category. The AI can sort{' '}
            {unsorted === 1 ? 'it' : 'them'} for you.
          </Body>
          <Button
            label="Sort with AI"
            busy={busy}
            onPress={() => void run(() => sortMyThings(supabase, account.of.ownerId))}
          />
          <Text style={styles.small}>
            Sends the names, and a photo when a name is not enough, to an AI service (Anthropic).
          </Text>
        </>
      )}
      {news && !sorting?.ask && toCheck.length + sorted.length + waiting + unsorted === 0 && (
        <>
          <Body>Nothing to check. Everything has a category.</Body>
          <Button label="Back to your stuff" onPress={() => router.dismissTo('/')} />
        </>
      )}
    </BackScreen>
  );
}

/** One thing to place: a guess with one tap, or anything else. */
function Check({
  item,
  photo,
  categories,
  onFile,
  onDeleted,
}: {
  item: MyItem;
  photo?: Photo;
  categories: Category[];
  onFile: (category: string, kind: string | null) => void;
  onDeleted: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const guesses = guessChoices(item.sort_guesses, categories);
  const [other, setOther] = useState(guesses.length === 0);
  const [pick, setPick] = useState<{ category: string | null; kind: string | null }>({
    category: null,
    kind: null,
  });
  const name = itemName(item);
  return (
    <View role="group" aria-label={name} style={styles.card}>
      <Pressable accessibilityRole="button" onPress={() => openThing(item.id)} style={styles.top}>
        <View style={styles.photo}>
          <ThingPhoto photo={photo} icon={32} color={colors.storedBlue} />
        </View>
        <Text style={styles.name}>{name}</Text>
      </Pressable>
      <View style={styles.choices}>
        {guesses.map((g) => (
          <Pill
            key={g.label}
            label={g.label}
            on={false}
            onPress={() => {
              tapped();
              onFile(g.category, g.kind);
            }}
          />
        ))}
        {!other && (
          <Pressable accessibilityRole="button" onPress={() => setOther(true)} style={styles.link}>
            <Text style={styles.linkText}>Something else</Text>
          </Pressable>
        )}
      </View>
      {other && (
        <>
          <CategoryField
            categories={categories}
            value={pick.category}
            kind={pick.kind}
            onChange={setPick}
          />
          {pick.category && (
            <Button label="Save" onPress={() => onFile(pick.category!, pick.kind)} />
          )}
        </>
      )}
      {canDelete(item) && <DeleteThing item={item} onDeleted={onDeleted} />}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  busy: {
    padding: 14,
    borderRadius: radii.md,
    overflow: 'hidden',
    backgroundColor: colors.greenTint,
    fontFamily: type.body,
    fontSize: 15,
    lineHeight: 21,
    color: colors.greenDark,
  },
  card: {
    padding: 12,
    gap: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  photo: {
    width: 84,
    height: 84,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: radii.sm,
    backgroundColor: colors.storedTint,
  },
  name: {
    flex: 1,
    fontFamily: type.semibold,
    fontSize: 17,
    lineHeight: 23,
    color: colors.ink,
  },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  link: { minHeight: touch.min, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: {
    fontFamily: type.semibold,
    fontSize: 15,
    color: colors.ink,
    textDecorationLine: 'underline',
  },
  list: {
    paddingHorizontal: 14,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  line: { minHeight: touch.min, justifyContent: 'center', paddingVertical: 8 },
  lineName: { fontFamily: type.semibold, fontSize: 15, lineHeight: 20, color: colors.ink },
  small: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
}));
