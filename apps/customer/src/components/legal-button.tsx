import {
  getLegalDocument,
  getPrivacyEmail,
  type LegalDocument,
  type LegalKind,
} from '@storage/api';

import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { LegalText } from '@/components/legal-text';
import { Body, Button, ErrorText, Heading } from '@/components/primitives';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';

/**
 * Opens the storage agreement or the privacy policy over the screen it is on. Not a route: it has
 * to work signed out too, and the router opens the app on any route that is always allowed.
 */
export function LegalButton({ kind, label }: { kind: LegalKind; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button label={label} variant="secondary" onPress={() => setOpen(true)} />
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <SafeAreaProvider>
          <Legal kind={kind} onClose={() => setOpen(false)} />
        </SafeAreaProvider>
      </Modal>
    </>
  );
}

function Legal({ kind, onClose }: { kind: LegalKind; onClose: () => void }) {
  const colors = useColors();
  const [document, setDocument] = useState<LegalDocument>();
  const [email, setEmail] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    getLegalDocument(supabase, kind)
      .then(setDocument)
      .catch(() => setFailed(true));
    if (kind === 'privacy')
      getPrivacyEmail(supabase)
        .then(setEmail)
        .catch(() => undefined);
  }, [kind]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
        <Heading>{kind === 'agreement' ? 'Storage agreement' : 'Privacy policy'}</Heading>
        {document ? (
          <LegalText document={document} />
        ) : failed ? (
          <ErrorText>Could not open this. Check your connection and try again.</ErrorText>
        ) : (
          <ActivityIndicator color={colors.green} />
        )}
        {email && <Body>Questions about privacy? Write to {email}.</Body>}
        <Button label="Close" variant="secondary" onPress={onClose} />
      </ScrollView>
    </SafeAreaView>
  );
}
