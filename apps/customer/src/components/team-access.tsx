// What someone on the team may do, and with which of the things.
import { spaceName, type Space, type TeamAccess } from '@storage/api';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Choice } from '@/components/choice';
import { type } from '@/lib/fonts';
import { themedStyles } from '@/lib/theme';

export function TeamAccessFields({
  value,
  spaces,
  onChange,
}: {
  value: TeamAccess;
  /** Their own places with something in them. */
  spaces: Space[];
  onChange: (access: TeamAccess) => void;
}) {
  const styles = useStyles();
  const { role, spaceIds } = value;
  const [picking, setPicking] = useState(!!spaceIds && spaceIds.length > 0);

  function which(ids: string[] | null, pick = false) {
    setPicking(pick);
    onChange({ ...value, spaceIds: ids });
  }

  return (
    <View style={{ gap: 14 }}>
      <View role="radiogroup" aria-label="What can they do?" style={styles.group}>
        <Text style={styles.label}>What can they do?</Text>
        <Choice
          kind="radio"
          on={role === 'view'}
          label="Look"
          detail="See the things, their photos and prices."
          onPress={() => onChange({ ...value, role: 'view' })}
        />
        <Choice
          kind="radio"
          on={role === 'manage'}
          label="Manage"
          detail={
            spaceIds
              ? 'Also add and change things, sell them and bring them home.'
              : 'Also add and change things, sell them, bring them home and book pickups.'
          }
          onPress={() => onChange({ ...value, role: 'manage' })}
        />
      </View>
      <View role="radiogroup" aria-label="Which things?" style={styles.group}>
        <Text style={styles.label}>Which things?</Text>
        <Choice
          kind="radio"
          on={!!spaceIds && !picking}
          label="Shared spaces only"
          detail="What belongs to the team. Your own things stay private."
          onPress={() => which([])}
        />
        {(spaces.length > 0 || picking) && (
          <Choice
            kind="radio"
            on={!!spaceIds && picking}
            label="Shared spaces and some of mine"
            detail="You pick which of your own bins and places."
            onPress={() => which(spaceIds ?? [], true)}
          />
        )}
        <Choice
          kind="radio"
          on={!spaceIds}
          label="Everything"
          detail="Also all that is yours, and what you add later."
          onPress={() => which(null)}
        />
      </View>
      {spaceIds && picking && (
        <View role="group" aria-label="Places" style={styles.group}>
          {spaces.map((s) => {
            const on = spaceIds.includes(s.id);
            return (
              <Choice
                key={s.id}
                kind="checkbox"
                on={on}
                label={spaceName(s)}
                detail={`${s.things} ${s.things === 1 ? 'thing' : 'things'}`}
                onPress={() =>
                  which(on ? spaceIds.filter((id) => id !== s.id) : [...spaceIds, s.id], true)
                }
              />
            );
          })}
        </View>
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  group: { gap: 8 },
  label: { fontFamily: type.semibold, fontSize: 14, color: colors.ink },
}));
