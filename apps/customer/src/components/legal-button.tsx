import {
  acceptAgreement,
  agreementToAccept,
  getLegalDocument,
  getPrivacyEmail,
  type LegalDocument,
} from '@storage/api';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, ScrollView } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { CheckRow } from '@/components/check-row';
import { LegalText } from '@/components/legal-text';
import { Body, Button, ErrorText, Heading } from '@/components/primitives';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';

/** What can be opened here. The plan's terms are accepted with an order: see plan-order.tsx. */
const TITLES = {
  agreement: 'Storage agreement',
  privacy: 'Privacy policy',
  app_terms: 'App and plan terms',
} as const;
type Kind = keyof typeof TITLES;
/**
 * Opens one of our legal texts over the screen it is on. Not a route: it has
 * to work signed out too, and the router opens the app on any route that is always allowed.
 */
export function LegalButton({
  kind,
  label,
  customerId,
}: {
  kind: Kind;
  label: string;
  /** Who has to accept the agreement: they can do that here too. */
  customerId?: string;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Button label={label} variant="secondary" onPress={() => setOpen(true)} />
      <Sheet visible={open} onClose={close}>
        <Legal kind={kind} customerId={customerId} onClose={close} />
      </Sheet>
    </>
  );
}

/** The storage agreement, on the first booking and after a new version. Accepting it books. */
export function AgreementFirst({
  visible,
  customerId,
  onAccepted,
  onClose,
}: {
  visible: boolean;
  customerId: string | undefined;
  onAccepted: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet visible={visible} onClose={onClose}>
      <Legal kind="agreement" customerId={customerId} onAccepted={onAccepted} onClose={onClose} />
    </Sheet>
  );
}

/** A page that slides over the screen it is on. */
export function Sheet({
  visible,
  onClose,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaProvider>{children}</SafeAreaProvider>
    </Modal>
  );
}

function Legal({
  kind,
  customerId,
  onAccepted,
  onClose,
}: {
  kind: Kind;
  customerId?: string;
  /** Given when a booking waits for it. */
  onAccepted?: () => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const [document, setDocument] = useState<LegalDocument>();
  const [toAccept, setToAccept] = useState(false);
  const [email, setEmail] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const first = onAccepted !== undefined;
  const mine = kind === 'agreement' ? customerId : undefined;

  const load = useCallback(async () => {
    try {
      const waiting = mine ? await agreementToAccept(supabase, mine) : null;
      setDocument(waiting ?? (await getLegalDocument(supabase, kind)));
      setToAccept(waiting !== null);
    } catch {
      setFailed(true);
    }
  }, [kind, mine]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    if (kind === 'privacy')
      getPrivacyEmail(supabase)
        .then(setEmail)
        .catch(() => undefined);
    return () => clearTimeout(t);
  }, [kind, load]);

  async function accept(version: number) {
    if (!agreed) return setError('Tick the box to accept first.');
    setBusy(true);
    setError(undefined);
    try {
      await acceptAgreement(supabase, version);
      if (onAccepted) return onAccepted();
      setToAccept(false);
    } catch (e) {
      setError(plainError(e, 'Could not save that. Check your connection and try again.'));
      setAgreed(false);
      // A newer version may be out: show that one.
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
        <Heading>{TITLES[kind]}</Heading>
        {first && <Body muted>Please read this before we store anything for you.</Body>}
        {document ? (
          <LegalText document={document} />
        ) : failed ? (
          <ErrorText>Could not open this. Check your connection and try again.</ErrorText>
        ) : (
          <ActivityIndicator color={colors.green} />
        )}
        {document && toAccept && (
          <>
            <CheckRow
              label="I have read this agreement and I accept it"
              on={agreed}
              onPress={() => {
                setAgreed(!agreed);
                setError(undefined);
              }}
            />
            {error && <ErrorText>{error}</ErrorText>}
            <Button
              label={first ? 'Accept and book' : 'Accept'}
              busy={busy}
              onPress={() => void accept(document.version)}
            />
          </>
        )}
        {document && mine && !toAccept && !first && <Body>You have accepted this agreement.</Body>}
        {email && <Body>Questions about privacy? Write to {email}.</Body>}
        <Button label={first ? 'Not now' : 'Close'} variant="secondary" onPress={onClose} />
      </ScrollView>
    </SafeAreaView>
  );
}
