// Light, dark, or the same as the phone.
import { radii, touch } from '@storage/ui';
import { Pressable, Text, View } from 'react-native';
import { THEME_CHOICES, themedStyles, useTheme } from '@/lib/theme';

export function ThemeChoices() {
  const { choice, choose } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.box}>
      <Text style={styles.title}>Appearance</Text>
      <View role="radiogroup" aria-label="Appearance" style={styles.choices}>
        {THEME_CHOICES.map(({ key, label }) => {
          const on = key === choice;
          return (
            <Pressable
              key={key}
              role="radio"
              aria-checked={on}
              onPress={() => choose(key)}
              style={[styles.choice, on && styles.on]}
            >
              <Text style={[styles.label, on && styles.labelOn]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  box: { gap: 8 },
  title: { fontSize: 16, lineHeight: 23, color: colors.ink },
  choices: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: colors.borderField,
    borderRadius: radii.md,
    backgroundColor: colors.white,
    overflow: 'hidden',
  },
  choice: {
    flexGrow: 1,
    minHeight: touch.staff,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  on: { backgroundColor: colors.ink },
  label: { fontSize: 16, fontWeight: '700', color: colors.ink },
  labelOn: { color: colors.white },
}));
