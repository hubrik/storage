// The storage agreement or the privacy policy, to read. Open to people who are not signed in.
import {
  getLegalDocument,
  getPrivacyEmail,
  legalKindSchema,
  type LegalDocument,
} from '@storage/api';
import { colors } from '@storage/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LegalText } from '@/components/legal-text';
import { Body, Button, ErrorText, Heading } from '@/components/primitives';
import { supabase } from '@/lib/supabase';

export default function Legal() {
  const params = useLocalSearchParams<{ kind?: string }>();
  const kind = legalKindSchema.catch('privacy').parse(params.kind);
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
        <Button
          label="Close"
          variant="secondary"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
