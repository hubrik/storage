// What went wrong, reviews, reports and blocking: for someone who stores with a host, and for the host.
import { getMyHostTrust, hostPhotoLinks, type HostTrust } from '@storage/api';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { BackScreen } from '@/components/back-screen';
import { HostClaimBox, HostPerson } from '@/components/host-trust';
import { Body, Outcome } from '@/components/primitives';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';

export default function ProblemsScreen() {
  const [trust, setTrust] = useState<HostTrust>();
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; ok?: boolean; about: string }>();

  const reload = useCallback(async () => {
    try {
      const all = await getMyHostTrust(supabase);
      setTrust(all);
      setProblem(undefined);
      // The words are still there without them.
      const paths = all.claims.flatMap((c) => c.notes.flatMap((n) => n.photos));
      setUrls(await hostPhotoLinks(supabase, paths).catch(() => ({})));
    } catch {
      setProblem('Could not load this. Check your connection.');
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  async function run(about: string, action: () => Promise<void>, done: string) {
    setBusy(true);
    setResult(undefined);
    try {
      await action();
      setResult({ text: done, ok: true, about });
      return true;
    } catch (e) {
      setResult({ text: plainError(e), about });
      return false;
    } finally {
      await reload();
      setBusy(false);
    }
  }
  const shared = (id: string) => ({
    busy,
    onRun: (action: () => Promise<void>, done: string) => run(id, action, done),
    outcome: result?.about === id && <Outcome text={result.text} ok={result.ok} />,
  });

  const { claims = [], stays = [] } = trust ?? {};
  return (
    <BackScreen
      title="Problems and reviews"
      loading={!trust}
      problem={trust ? undefined : problem}
      onReload={reload}
    >
      {claims.length + stays.length === 0 && (
        <Body>
          Nothing here yet. It starts once you store with a host, or someone stores with you.
        </Body>
      )}
      {claims.map((c) => (
        <HostClaimBox key={c.id} claim={c} urls={urls} {...shared(c.id)} />
      ))}
      {stays.map((s) => (
        <HostPerson key={s.id} stay={s} {...shared(s.id)} />
      ))}
      {stays.length > 0 && (
        <Body muted>
          {`You can tell us that something is wrong until ${trust!.claim_days} days after everything was collected.`}
        </Body>
      )}
    </BackScreen>
  );
}
