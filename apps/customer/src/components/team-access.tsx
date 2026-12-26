// What someone on the team may do, and with which of the things.
import { placeName, type Space, type TeamAccess } from '@storage/api';
import { radii, touch } from '@storage/ui';
import { Pressable, Text, View } from 'react-native';
import { LineIcon } from '@/components/line-icon';
import { type } from '@/lib/fonts';
import { tapped } from '@/lib/tap';
import { themedStyles, useColors } from '@/lib/theme';

export const spaceName = (space: Space) => placeName({ location: space }) ?? space.name;

export function TeamAccessFields({
  value,
  spaces,
  onChange,
}: {
  value: TeamAccess;
  spaces: Space[];
  onChange: (access: TeamAccess) => void;
}) {
  const styles = useStyles();
  const { role, spaceIds } = value;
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
              ? 'Also change details, sell things and bring them home.'
              : 'Also change details, sell things, bring them home and book pickups.'
          }
          onPress={() => onChange({ ...value, role: 'manage' })}
        />
      </View>
      <View role="radiogroup" aria-label="Which things?" style={styles.group}>
        <Text style={styles.label}>Which things?</Text>
        <Choice
          kind="radio"
          on={!spaceIds}
          label="Everything"
          detail="Also what you store later."
          onPress={() => onChange({ ...value, spaceIds: null })}
        />
        {(spaces.length > 0 || spaceIds) && (
          <Choice
            kind="radio"
            on={!!spaceIds}
            label="Only some places"
            detail="You pick the bins and spots."
            onPress={() => onChange({ ...value, spaceIds: spaceIds ?? [] })}
          />
        )}
      </View>
      {spaceIds && (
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
                  onChange({
                    ...value,
                    spaceIds: on ? spaceIds.filter((id) => id !== s.id) : [...spaceIds, s.id],
                  })
                }
              />
            );
          })}
        </View>
      )}
    </View>
  );
}

function Choice({
  kind,
  on,
  label,
  detail,
  onPress,
}: {
  kind: 'radio' | 'checkbox';
  on: boolean;
  label: string;
  detail: string;
  onPress: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole={kind}
      aria-checked={on}
      onPress={() => {
        tapped();
        onPress();
      }}
      style={[styles.choice, on && styles.choiceOn]}
    >
      <View style={[styles.mark, kind === 'radio' && styles.round, on && styles.markOn]}>
        {on && <LineIcon name="check" size={14} color={colors.white} />}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.choiceLabel}>{label}</Text>
        <Text style={styles.detail}>{detail}</Text>
      </View>
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => ({
  group: { gap: 8 },
  label: { fontFamily: type.semibold, fontSize: 14, color: colors.ink },
  choice: {
    minHeight: touch.min + 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  choiceOn: { borderColor: colors.green, backgroundColor: colors.greenWash },
  mark: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.borderField,
    backgroundColor: colors.white,
  },
  round: { borderRadius: 12 },
  markOn: { borderColor: colors.green, backgroundColor: colors.green },
  choiceLabel: { fontFamily: type.semibold, fontSize: 16, color: colors.ink },
  detail: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
}));
