// People who ask to store with this host: what they bring and when, and the answer.
import { answerHostVisit, getHostWork, hostPhotoUrls, type HostVisit } from '@storage/api';
import { bringLine, ratingLine, stop, visitWhen } from '@storage/core';
import { radii } from '@storage/ui';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { SectionTitle } from '@/components/back-screen';
import { Body, Button, Field, Outcome } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { supabase } from '@/lib/supabase';
import { themedStyles } from '@/lib/theme';

type Asked = { visit: HostVisit; timeZone: string; photos: string[] };

async function loadAsked(applicationId: string): Promise<Asked[]> {
  const place = (await getHostWork(supabase)).find((w) => w.id === applicationId);
  return Promise.all(
    (place?.visits ?? [])
      .filter((v) => v.status === 'asked')
      .map(async (visit) => ({
        visit,
        timeZone: place!.timezone,
        // The words are enough to answer when the photos do not load.
        photos: await hostPhotoUrls(supabase, visit.photos).catch(() => []),
      })),
  );
}

export function HostRequests({
  a,
  busy,
  onRun,
}: {
  a: { id: string; asked: number };
  busy: boolean;
  onRun: (action: () => Promise<void>, done: string) => Promise<void>;
}) {
  const styles = useStyles();
  const [asked, setAsked] = useState<Asked[]>([]);
  const [failed, setFailed] = useState(false);
  const [refusing, setRefusing] = useState<string>();
  const [words, setWords] = useState('');
  useEffect(() => {
    let gone = false;
    loadAsked(a.id).then(
      (all) => !gone && setAsked(all),
      () => !gone && setFailed(true),
    );
    return () => {
      gone = true;
    };
  }, [a.id, a.asked]);

  return (
    <>
      <SectionTitle>Wants to store with you</SectionTitle>
      {failed && <Outcome text="Could not load this. Check your connection." />}
      {asked.map(({ visit: v, timeZone, photos }) => (
        <View key={v.id} style={styles.box}>
          <Text style={styles.name}>{`${v.renter}, ${bringLine(v.bins, v.large)}`}</Text>
          <Body>{stop(`Comes ${visitWhen(v.starts_at, timeZone)}`)}</Body>
          {!!v.what && <Body>{v.what}</Body>}
          {ratingLine(v.rating) && (
            <Body muted>{`Other hosts gave them ${ratingLine(v.rating)}.`}</Body>
          )}
          {photos.map((uri, i) => (
            <Image
              key={v.photos[i]}
              source={{ uri }}
              contentFit="contain"
              accessibilityLabel={`Photo ${i + 1} of what ${v.renter} brings`}
              style={styles.photo}
            />
          ))}
          {refusing === v.id ? (
            <>
              <Field
                label="Why not? They read it. You may leave it empty."
                value={words}
                onChangeText={setWords}
                maxLength={1000}
              />
              <Button
                label="Send the no"
                busy={busy}
                onPress={() =>
                  void onRun(
                    () => answerHostVisit(supabase, v.id, false, words),
                    `We told ${v.renter}.`,
                  )
                }
              />
              <Button label="Not yet" variant="secondary" onPress={() => setRefusing(undefined)} />
            </>
          ) : (
            <>
              <Body muted>After a yes they get your address.</Body>
              <Button
                label={`Yes, ${v.renter} can come`}
                busy={busy}
                onPress={() =>
                  void onRun(
                    () => answerHostVisit(supabase, v.id, true),
                    `${v.renter} can come. Take the things in with the Staff app.`,
                  )
                }
              />
              <Button
                label="No"
                variant="secondary"
                onPress={() => {
                  setWords('');
                  setRefusing(v.id);
                }}
              />
            </>
          )}
        </View>
      ))}
    </>
  );
}

const useStyles = themedStyles((colors) => ({
  box: {
    padding: 14,
    gap: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  name: { fontFamily: type.semibold, fontSize: 17, lineHeight: 24, color: colors.ink },
  photo: { height: 200, borderRadius: radii.sm },
}));
