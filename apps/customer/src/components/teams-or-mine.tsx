// Whose the new things are, in a shared space: the team's, or of the one who adds them.
import { View } from 'react-native';
import { SectionTitle } from '@/components/back-screen';
import { Choice } from '@/components/choice';
import { useTeams } from '@/lib/teams';

export function TeamsOrMine({
  team,
  theirs,
  onChange,
}: {
  /** Its name. */
  team: string | null;
  /** Of the one who adds them, not the team's. */
  theirs: boolean;
  onChange: (theirs: boolean) => void;
}) {
  const { mine } = useTeams();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Whose they are" style={{ gap: 8 }}>
      <SectionTitle>Whose are they?</SectionTitle>
      <Choice
        kind="radio"
        on={!theirs}
        label={team ?? mine.name ?? 'My team'}
        detail="They belong to all of you, like this space."
        onPress={() => onChange(false)}
      />
      <Choice
        kind="radio"
        on={theirs}
        label="Mine"
        detail="The team sees them in here. Only you can change or sell them."
        onPress={() => onChange(true)}
      />
    </View>
  );
}
