// Add a place, floor, area, shelf or bin. A bin gets its label in the same go.
import { addOwnPlace } from '@storage/api';
import { nextName, PLACE_IDEAS, PLACE_KIND, type MapKind, type OwnPlace } from '@storage/core';
import { radii } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Choice } from '@/components/choice';
import { Body, Button, Field, Outcome } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { Pill } from '@/components/shop-filters';
import { type } from '@/lib/fonts';
import { labelError } from '@/lib/own-places';
import { supabase } from '@/lib/supabase';
import { themedStyles } from '@/lib/theme';

export function AddPlace({
  kind,
  parent,
  places,
  ownerId,
  shared = false,
  team,
  onAdded,
  onCancel,
}: {
  kind: MapKind;
  /** Null for a whole new place. */
  parent: OwnPlace | null;
  places: OwnPlace[];
  ownerId?: string;
  /** A whole new place starts as the team's. */
  shared?: boolean;
  /** The team it can be for, to choose that here. */
  team?: string;
  onAdded: (id: string, name: string) => void;
  onCancel: () => void;
}) {
  const styles = useStyles();
  const [id] = useState(() => Crypto.randomUUID());
  const [name, setName] = useState(kind === 'site' ? '' : nextName(places, kind));
  const [forTeam, setForTeam] = useState(shared);
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const word = PLACE_KIND[kind].toLowerCase();

  async function add(labelCode?: string) {
    if (!name.trim()) return setError('Give it a name.');
    setBusy(true);
    setError(undefined);
    try {
      await addOwnPlace(supabase, {
        id,
        kind,
        name,
        parentId: parent?.id ?? null,
        labelCode,
        ownerId,
        shared: forTeam,
      });
      onAdded(id, name.trim());
    } catch (e) {
      setError(labelError(e));
      setBusy(false);
    }
  }

  return (
    <View style={styles.card}>
      <Field
        label={`Name of the ${word}`}
        value={name}
        onChangeText={(t) => {
          setName(t);
          setError(undefined);
        }}
        maxLength={60}
      />
      {kind === 'site' && (
        <View style={styles.ideas}>
          {PLACE_IDEAS.filter((i) => !places.some((p) => p.name === i)).map((idea) => (
            <Pill key={idea} label={idea} on={name === idea} onPress={() => setName(idea)} />
          ))}
        </View>
      )}
      {team && (
        <View role="radiogroup" aria-label="Whose is it?" style={{ gap: 8 }}>
          <Text style={styles.label}>Whose is it?</Text>
          <Choice
            kind="radio"
            on={!forTeam}
            label="Mine"
            detail="Only you see it, and people you let see everything."
            onPress={() => setForTeam(false)}
          />
          <Choice
            kind="radio"
            on={forTeam}
            label={team}
            detail="A shared space. Everyone on the team sees it."
            onPress={() => setForTeam(true)}
          />
        </View>
      )}
      {kind === 'bin' && scanning && (
        <Scanner prompt="Scan the new label" busy={busy} onScan={(code) => void add(code)} />
      )}
      {kind === 'bin' && !scanning && (
        <>
          <Body muted>Stick a blank label on the bin, then scan it.</Body>
          <Button label="Scan its label" onPress={() => setScanning(true)} />
        </>
      )}
      {error && <Outcome text={error} />}
      <Button
        label={kind === 'bin' ? 'Add it, and label it later' : `Add the ${word}`}
        variant={kind === 'bin' ? 'secondary' : 'primary'}
        busy={busy}
        onPress={() => void add()}
      />
      <Button label="Cancel" variant="secondary" onPress={onCancel} />
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  card: {
    padding: 16,
    gap: 12,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  label: { fontFamily: type.semibold, fontSize: 14, color: colors.ink },
  ideas: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
}));
