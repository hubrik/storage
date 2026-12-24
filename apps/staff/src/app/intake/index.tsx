// Step 1 of intake: whose things are these? A bin that was looked up first (into…) goes along.
import { searchCustomers } from '@storage/api';
import { colors, radii, touch } from '@storage/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, ErrorText, Field, Heading, Screen } from '@/components/primitives';
import { loadRecent, rememberCustomer, type RecentCustomer } from '@/lib/recent-customers';
import { supabase } from '@/lib/supabase';

export default function PickCustomer() {
  const into = useLocalSearchParams<{ intoCode?: string; intoName?: string; intoKind?: string }>();
  const [text, setText] = useState('');
  const [results, setResults] = useState<RecentCustomer[]>([]);
  const [error, setError] = useState<string>();
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    void loadRecent().then((r) => {
      if (!searched) setResults(r);
    });
  }, [searched]);

  useEffect(() => {
    if (text.trim().length < 2) return;
    const timer = setTimeout(() => {
      searchCustomers(supabase, text)
        .then((rows) => {
          setResults(rows);
          setSearched(true);
          setError(undefined);
        })
        .catch(() =>
          setError('No signal to search. Pick a recent customer, or try again by the door.'),
        );
    }, 300);
    return () => clearTimeout(timer);
  }, [text]);

  function start(c: RecentCustomer) {
    void rememberCustomer(c);
    router.replace({
      pathname: '/intake/session',
      params: { ...into, customerId: c.id, name: c.full_name ?? c.email ?? '' },
    });
  }

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Screen>
        <Heading>Whose things?</Heading>
        <Field
          label="Name, email or phone"
          value={text}
          onChangeText={setText}
          autoCorrect={false}
          autoFocus
        />
        {error && <ErrorText>{error}</ErrorText>}
        {!searched && results.length > 0 && <Body muted>Recent customers</Body>}
        <FlatList
          data={results}
          keyExtractor={(c) => c.id}
          contentContainerStyle={{ gap: 10 }}
          ListEmptyComponent={searched ? <Body muted>No customer found.</Body> : undefined}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              onPress={() => start(item)}
              style={({ pressed }) => ({
                minHeight: touch.staff,
                justifyContent: 'center',
                padding: 14,
                borderRadius: radii.md,
                backgroundColor: pressed ? colors.paper : colors.white,
                borderWidth: 1,
                borderColor: colors.border,
              })}
            >
              <Text style={{ fontSize: 19, fontWeight: '700', color: colors.ink }}>
                {item.full_name ?? 'No name'}
              </Text>
              <Text style={{ fontSize: 15, color: colors.muted }}>
                {[item.email, item.phone].filter(Boolean).join(' · ')}
              </Text>
            </Pressable>
          )}
        />
        <Button
          label="Add a new customer"
          variant="secondary"
          onPress={() => router.push({ pathname: '/intake/new-customer', params: into })}
        />
      </Screen>
    </SafeAreaView>
  );
}
