// What someone stores with a host: the visit that is planned, the code for the door, checking it on
// their own phone, collecting, and ending it.
import { photoUrls, type HostStorage } from '@storage/api';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { BackScreen, SectionTitle } from '@/components/back-screen';
import { HostPayments, StripeButton } from '@/components/host-money';
import { HostStay } from '@/components/host-stay';
import { Body, Button, Outcome } from '@/components/primitives';
import { useHostStorage } from '@/lib/host-storage';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';

/** Links to the photos of everything that is stored. */
function usePhotos(storage: HostStorage | undefined) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const paths = useMemo(
    () => (storage?.stays ?? []).flatMap((s) => s.things.flatMap((t) => t.photo ?? [])).join(' '),
    [storage],
  );
  useEffect(() => {
    let gone = false;
    if (paths)
      photoUrls(supabase, paths.split(' ')).then(
        (all) => !gone && setUrls(all),
        () => undefined, // The names are still there.
      );
    return () => {
      gone = true;
    };
  }, [paths]);
  return urls;
}

export default function HostStorageScreen() {
  const { storage, problem, reload } = useHostStorage();
  const urls = usePhotos(storage);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; ok?: boolean; stay: string }>();

  async function run(stay: string, action: () => Promise<void>, done: string) {
    setBusy(true);
    setResult(undefined);
    try {
      await action();
      setResult({ text: done, ok: true, stay });
      return true;
    } catch (e) {
      setResult({ text: plainError(e), stay });
      return false;
    } finally {
      await reload();
      setBusy(false);
    }
  }

  const stays = storage?.stays ?? [];
  const payments = storage?.payments ?? [];
  const unpaid = payments.some((p) => p.status === 'failed');
  return (
    <BackScreen
      title="Store with a host"
      loading={!storage}
      problem={storage ? undefined : problem}
      onReload={async () => void (await reload())}
    >
      {/* What came of it, when the storage it was about is gone. */}
      {result && !stays.some((s) => s.id === result.stay) && (
        <Outcome text={result.text} ok={result.ok} />
      )}
      {unpaid && (
        <>
          <SectionTitle>A payment did not go through</SectionTitle>
          <Body>
            Change your card, and we try again at once. You can collect your things as always, but
            not bring more until it is paid.
          </Body>
          <StripeButton what="card" change onBack={reload} />
        </>
      )}
      {stays.length === 0 && (
        <Body>
          A host is someone near you with a dry, locked space. They take your things in with you,
          label them, and close every bin with a numbered seal.
        </Body>
      )}
      {stays.map((s) => (
        <HostStay
          key={s.id}
          stay={s}
          urls={urls}
          noticeDays={storage!.notice_days.you}
          canAdd={storage!.can_find && !unpaid}
          busy={busy}
          result={result?.stay === s.id ? result : undefined}
          onRun={(action, done) => run(s.id, action, done)}
        />
      ))}
      {storage?.can_find && !unpaid && (
        <Button
          label={stays.length > 0 ? 'Find another host' : 'Find a host'}
          variant={stays.length > 0 ? 'secondary' : 'primary'}
          onPress={() => router.push('/host-storage/find')}
        />
      )}
      {storage && !storage.can_find && stays.length === 0 && <Body muted>It is not open yet.</Body>}
      {storage && (
        <Button
          label="Problems and reviews"
          variant="secondary"
          onPress={() => router.push('/host-storage/problems')}
        />
      )}
      {payments.length > 0 && (
        <>
          <SectionTitle>Payments</SectionTitle>
          <HostPayments payments={payments} />
        </>
      )}
    </BackScreen>
  );
}
