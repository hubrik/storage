// Find a host with room, and ask to bring things. The address comes only after a yes.
import {
  addHostPhoto,
  askHost,
  askHostSchema,
  findHosts,
  HOST_PHOTOS_MAX,
  type FoundHost,
} from '@storage/api';
import {
  bringLine,
  HOST_PAY_WORDS,
  hostRules,
  hoursLines,
  quoteLine,
  searchHosts,
} from '@storage/core';
import { radii } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { BackScreen, goBack, SectionTitle } from '@/components/back-screen';
import { CheckRow } from '@/components/check-row';
import { StripeButton } from '@/components/host-money';
import { LinkRow } from '@/components/link-row';
import { Body, Button, Field, Outcome } from '@/components/primitives';
import { SearchField } from '@/components/search-field';
import { VisitTimes } from '@/components/visit-times';
import { useHostStorage } from '@/lib/host-storage';
import { pickPhoto } from '@/lib/photos';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';

const whole = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : text.trim() ? NaN : 0);

export default function FindHostScreen() {
  const colors = useColors();
  const { host: wanted } = useLocalSearchParams<{ host?: string }>();
  const me = useSession().session?.user.id;
  const { storage, reload } = useHostStorage();
  const [binsText, setBins] = useState('1');
  const [largeText, setLarge] = useState('0');
  const [words, setWords] = useState('');
  const [found, setFound] = useState<{ for: string; hosts: FoundHost[] }>();
  const [chosen, setChosen] = useState<string | undefined>(wanted);
  const [what, setWhat] = useState('');
  const [photos, setPhotos] = useState<{ path: string; uri: string }[]>([]);
  const [time, setTime] = useState<string>();
  const [rules, setRules] = useState(false);
  const [busy, setBusy] = useState<'photo' | 'ask'>();
  const [problem, setProblem] = useState<string>();
  // The same for every try, so that a second one after a lost answer does not ask twice.
  const [visitId] = useState(() => Crypto.randomUUID());
  const bins = whole(binsText);
  const large = whole(largeText);
  const amount = bins + large > 0 ? `${bins} ${large}` : undefined;

  useEffect(() => {
    if (!amount) return;
    let gone = false;
    const [b = 0, l = 0] = amount.split(' ').map(Number);
    findHosts(supabase, b, l).then(
      (hosts) => !gone && setFound({ for: amount, hosts }),
      (e: unknown) => !gone && setProblem(plainError(e)),
    );
    return () => {
      gone = true;
    };
  }, [amount]);
  const hosts = found && found.for === amount ? found.hosts : undefined;
  const host = hosts?.find((h) => h.id === chosen);
  const shown = searchHosts(hosts ?? [], words);

  async function addPhoto(source: 'camera' | 'library') {
    if (!me) return;
    setBusy('photo');
    setProblem(undefined);
    try {
      const jpeg = await pickPhoto(source);
      if (!jpeg) return;
      const path = await addHostPhoto(supabase, { userId: me, id: Crypto.randomUUID(), jpeg });
      const { data } = await supabase.storage.from('host-photos').createSignedUrl(path, 3600);
      setPhotos((was) => [...was, { path, uri: data?.signedUrl ?? '' }]);
    } catch (e) {
      setProblem(plainError(e));
    } finally {
      setBusy(undefined);
    }
  }

  async function ask() {
    const asked = askHostSchema.safeParse({
      visitId,
      applicationId: chosen,
      what,
      bins,
      large,
      startsAt: time,
      rules,
      photos: photos.map((p) => p.path),
    });
    if (!asked.success)
      return setProblem(asked.error.issues[0]?.message ?? 'Check what you filled in.');
    setBusy('ask');
    setProblem(undefined);
    try {
      await askHost(supabase, asked.data);
      router.dismissTo('/host-storage');
    } catch (e) {
      setProblem(plainError(e));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <BackScreen
      title={host ? `Ask ${host.host}` : 'Find a host'}
      onBack={host && !wanted ? () => setChosen(undefined) : goBack}
    >
      {!host && (
        <>
          <Field
            label="How many bins?"
            value={binsText}
            onChangeText={setBins}
            inputMode="numeric"
            maxLength={3}
          />
          <Field
            label="How many things that do not fit in a bin?"
            value={largeText}
            onChangeText={setLarge}
            inputMode="numeric"
            maxLength={2}
          />
          <SectionTitle>Who has room</SectionTitle>
          {!amount ? (
            <Body muted>Say how much you want to store.</Body>
          ) : !hosts ? (
            !problem && <ActivityIndicator color={colors.green} />
          ) : hosts.length === 0 ? (
            <Body>
              {wanted
                ? 'Your host has no room for that now.'
                : 'Nobody has room for that right now. Try fewer bins, or look again later.'}
            </Body>
          ) : (
            <>
              <SearchField label="Part of town or name" value={words} onChange={setWords} />
              {shown.length === 0 && <Body muted>Nobody here matches that.</Body>}
              {shown.map((h) => (
                <LinkRow
                  key={h.id}
                  icon="home"
                  label={`${h.host}, ${h.area}`}
                  detail={`${quoteLine(h, bins, large)} ${h.intro}`}
                  onPress={() => {
                    setTime(undefined);
                    setProblem(undefined);
                    setChosen(h.id);
                  }}
                />
              ))}
            </>
          )}
        </>
      )}
      {host && (
        <>
          <Body>{host.intro}</Body>
          <Body muted>{`${host.area}. Open ${hoursLines(host.opening).join(', ')}.`}</Body>
          {wanted && (
            <>
              <Field
                label="How many bins?"
                value={binsText}
                onChangeText={setBins}
                inputMode="numeric"
                maxLength={3}
              />
              <Field
                label="How many things that do not fit in a bin?"
                value={largeText}
                onChangeText={setLarge}
                inputMode="numeric"
                maxLength={2}
              />
            </>
          )}
          <Body>{`${bringLine(bins, large)}: ${quoteLine(host, bins, large)}`}</Body>
          <Body muted>{HOST_PAY_WORDS}</Body>
          {storage && !storage.card && (
            <>
              <SectionTitle>First, a card</SectionTitle>
              <Body>You need one to ask a host.</Body>
              <StripeButton what="card" onBack={reload} />
            </>
          )}
          <SectionTitle>What do you bring?</SectionTitle>
          <Field
            label="In a few words"
            placeholder="Camping gear and winter clothes"
            value={what}
            onChangeText={setWhat}
            multiline
            maxLength={1000}
            style={{ minHeight: 90, paddingVertical: 12, textAlignVertical: 'top' }}
          />
          {photos.length > 0 && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {photos.map((p, i) => (
                <Image
                  key={p.path}
                  source={{ uri: p.uri }}
                  accessibilityLabel={`Photo ${i + 1} of what you bring`}
                  style={{ width: 96, height: 96, borderRadius: radii.sm }}
                />
              ))}
            </View>
          )}
          {photos.length < HOST_PHOTOS_MAX && (
            <>
              <Body muted>{`A photo or two helps ${host.host} to say yes.`}</Body>
              <Button
                label="Take a photo"
                variant="secondary"
                busy={busy === 'photo'}
                onPress={() => void addPhoto('camera')}
              />
              <Button
                label="Choose a photo"
                variant="secondary"
                busy={busy === 'photo'}
                onPress={() => void addPhoto('library')}
              />
            </>
          )}
          <SectionTitle>When do you come?</SectionTitle>
          <VisitTimes
            applicationId={host.id}
            timeZone={host.timezone}
            value={time}
            onChange={setTime}
          />
          <SectionTitle>The rules</SectionTitle>
          {storage && hostRules(storage.notice_days).map((r) => <Body key={r}>{`• ${r}`}</Body>)}
          <CheckRow
            label="I agree to these rules"
            on={rules}
            onPress={() => {
              setRules(!rules);
              setProblem(undefined);
            }}
          />
          {problem && <Outcome text={problem} />}
          <Button
            label={`Ask ${host.host}`}
            busy={busy === 'ask'}
            disabled={!storage?.card}
            onPress={() => void ask()}
          />
        </>
      )}
      {!host && problem && <Outcome text={problem} />}
    </BackScreen>
  );
}
