// Whose things are these? Search, or pick one of the last customers.
import { searchCustomers } from '@storage/api';
import { radii, touch } from '@storage/ui';
import { useEffect, useState } from 'react';
import { Pressable, Text } from 'react-native';
import { loadRecent, rememberCustomer, type RecentCustomer } from '@/lib/recent-customers';
import { supabase } from '@/lib/supabase';
import { Body, Button, ErrorText, Field, Heading } from './primitives';
import { useColors } from '@/lib/theme';

export function CustomerPicker({
  onPick,
  onNew,
}: {
  onPick: (customer: RecentCustomer) => void;
  onNew: () => void;
}) {
  const colors = useColors();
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

  return (
    <>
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
      {searched && results.length === 0 && (
        <Body muted>
          No customer of your site found. If they use STOR.IST already, add them with the same email
          and their account opens.
        </Body>
      )}
      {results.map((c) => (
        <Pressable
          key={c.id}
          accessibilityRole="button"
          onPress={() => {
            void rememberCustomer(c);
            onPick(c);
          }}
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
            {c.full_name ?? 'No name'}
          </Text>
          <Text style={{ fontSize: 15, color: colors.muted }}>
            {[c.email, c.phone].filter(Boolean).join(' · ')}
          </Text>
        </Pressable>
      ))}
      <Button label="Add a new customer" variant="secondary" onPress={onNew} />
    </>
  );
}
