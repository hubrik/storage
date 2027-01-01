// A host's own settings: when people can come, and who helps. The work itself is in the staff app.
import {
  addHostHelper,
  askHostStop,
  helperLine,
  hostHelperSchema,
  hostListingSchema,
  removeHostHelper,
  saveHostListing,
  saveHostTimes,
  type HostApplication,
} from '@storage/api';
import { clockTime, clockWords, HOST_WEEK, type HostHours } from '@storage/core';
import { radii } from '@storage/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { SectionTitle } from '@/components/back-screen';
import { Confirm } from '@/components/confirm';
import { Body, Button, Field } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { supabase } from '@/lib/supabase';
import { themedStyles } from '@/lib/theme';

type Props = {
  a: HostApplication;
  busy: boolean;
  onRun: (action: () => Promise<void>, done: string) => Promise<void>;
  onProblem: (text: string) => void;
};

export function HostWork(props: Props) {
  const { a } = props;
  return (
    <>
      <SectionTitle>Your work</SectionTitle>
      <Body>
        You take things in with the STOR.IST Staff app. Sign in there with the same email. It starts
        with {a.trained_at ? 'the people who store with you' : 'a short training'}.
      </Body>
      <Body muted>
        In use: {a.bins_used} of {a.bins_max} bins and {a.large_used} of {a.large_max} large things.
      </Body>
      <SectionTitle>Opening times</SectionTitle>
      <Times {...props} />
      <SectionTitle>What people read</SectionTitle>
      <Listing {...props} />
      <SectionTitle>Helpers</SectionTitle>
      <Helpers key={a.helpers.length} {...props} />
      <SectionTitle>When something goes wrong</SectionTitle>
      <Button
        label="Problems and reviews"
        variant="secondary"
        onPress={() => router.push('/host-storage/problems')}
      />
      {a.bins_used + a.large_used > 0 && <StopNow {...props} />}
    </>
  );
}

/** Something happened, and everything has to leave. */
function StopNow({ busy, onRun }: Props) {
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState('');
  if (!open)
    return (
      <Button label="I have to stop at once" variant="secondary" onPress={() => setOpen(true)} />
    );
  return (
    <>
      <Body>
        For an emergency, such as a flood or illness. We call you, tell the people who store with
        you, and collect what they cannot. In danger, call 911 first.
      </Body>
      <Field label="What happened?" value={words} onChangeText={setWords} maxLength={1000} />
      <Button
        label="Tell STOR.IST"
        busy={busy}
        disabled={words.trim().length < 3}
        onPress={() =>
          void onRun(async () => {
            await askHostStop(supabase, words);
            setOpen(false);
          }, 'We know now. We contact you as soon as we can.')
        }
      />
      <Button label="Never mind" variant="secondary" onPress={() => setOpen(false)} />
    </>
  );
}

function Times({ a, busy, onRun, onProblem }: Props) {
  const styles = useStyles();
  const [typed, setTyped] = useState(() =>
    HOST_WEEK.map(({ weekday, name }) => {
      const day = a.opening.find((h) => h.weekday === weekday);
      return {
        weekday,
        name,
        opens: day ? clockWords(day.opens) : '',
        closes: day ? clockWords(day.closes) : '',
      };
    }),
  );
  const set = (weekday: number, part: { opens?: string; closes?: string }) =>
    setTyped((was) => was.map((d) => (d.weekday === weekday ? { ...d, ...part } : d)));

  function save() {
    const week: HostHours[] = [];
    for (const { weekday, name, ...d } of typed) {
      if (!d.opens.trim() && !d.closes.trim()) continue;
      const opens = clockTime(d.opens);
      const closes = clockTime(d.closes);
      if (!opens || !closes) return onProblem(`${name}: give both times, like 9 am and 5 pm.`);
      if (closes <= opens) return onProblem(`${name} has to close after it opens.`);
      week.push({ weekday, opens, closes });
    }
    void onRun(() => saveHostTimes(supabase, week), 'Times saved.');
  }

  return (
    <>
      <Body muted>
        When people can bring and collect things. Leave a day empty when you are closed.
      </Body>
      {typed.map((d) => (
        <View key={d.weekday} style={styles.day}>
          <View style={{ flex: 1 }}>
            <Field
              label={`${d.name}, from`}
              placeholder="9 am"
              value={d.opens}
              onChangeText={(opens) => set(d.weekday, { opens })}
              maxLength={8}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Field
              label={`${d.name}, until`}
              placeholder="5 pm"
              value={d.closes}
              onChangeText={(closes) => set(d.weekday, { closes })}
              maxLength={8}
            />
          </View>
        </View>
      ))}
      <Button label="Save the times" variant="secondary" busy={busy} onPress={save} />
    </>
  );
}

function Listing({ a, busy, onRun, onProblem }: Props) {
  const [area, setArea] = useState(a.area ?? '');
  const [intro, setIntro] = useState(a.intro ?? '');

  function save() {
    const listing = hostListingSchema.safeParse({ area, intro });
    if (listing.success) void onRun(() => saveHostListing(supabase, listing.data), 'Saved.');
    else onProblem(listing.error.issues[0]?.message ?? 'Check what you filled in.');
  }

  return (
    <>
      <Body muted>
        {a.listed
          ? 'People can find your space. They see this, your first name, your times and your prices. They get the address after you say yes.'
          : 'People find your space once you are approved and this and your opening times are filled in. They get the address after you say yes.'}
      </Body>
      <Field
        label="Part of town"
        placeholder="Uphill, Nelson"
        value={area}
        onChangeText={setArea}
        maxLength={80}
      />
      <Field
        label="A few words about the space, without the address"
        placeholder="A dry, heated basement. No smoke, one cat upstairs."
        value={intro}
        onChangeText={setIntro}
        multiline
        maxLength={500}
        style={{ minHeight: 90, paddingVertical: 12, textAlignVertical: 'top' }}
      />
      <Button label="Save what people read" variant="secondary" busy={busy} onPress={save} />
    </>
  );
}

function Helpers({ a, busy, onRun, onProblem }: Props) {
  const styles = useStyles();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [removing, setRemoving] = useState<string>();

  function add() {
    const helper = hostHelperSchema.safeParse({ name, email });
    if (helper.success)
      void onRun(() => addHostHelper(supabase, helper.data), 'Added. We check them first.');
    else onProblem(helper.error.issues[0]?.message ?? 'Give their name and email.');
  }

  return (
    <>
      <Body muted>
        Someone who takes things in with you. We check their ID and criminal record first, and they
        need their own STOR.IST account.
      </Body>
      {a.helpers.map((h) => (
        <View key={h.id} style={styles.box}>
          <Text style={styles.name}>{h.name}</Text>
          <Text style={styles.detail}>{h.email}</Text>
          <Text style={styles.detail}>{helperLine(h)}</Text>
          {removing === h.id ? (
            <Confirm
              question={`Remove ${h.name}?`}
              detail="They can no longer take things in or see what is stored."
              yes="Yes, remove"
              no="Keep them"
              busy={busy}
              onYes={() =>
                void onRun(() => removeHostHelper(supabase, h.id), `${h.name} is removed.`)
              }
              onNo={() => setRemoving(undefined)}
            />
          ) : (
            <Button
              label={`Remove ${h.name}`}
              variant="secondary"
              onPress={() => setRemoving(h.id)}
            />
          )}
        </View>
      ))}
      <Field label="Their name" value={name} onChangeText={setName} maxLength={120} />
      <Field
        label="Their email"
        value={email}
        onChangeText={setEmail}
        inputMode="email"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={200}
      />
      <Button label="Add a helper" variant="secondary" busy={busy} onPress={add} />
    </>
  );
}

const useStyles = themedStyles((colors) => ({
  day: { flexDirection: 'row', gap: 12 },
  box: {
    padding: 14,
    gap: 6,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  name: { fontFamily: type.semibold, fontSize: 16, lineHeight: 22, color: colors.ink },
  detail: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
}));
