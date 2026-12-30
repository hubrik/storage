// The map in 3D or from above.
import { radii, touch } from '@storage/ui';
import { Pressable, Text, View } from 'react-native';
import { type } from '@/lib/fonts';
import { tapped } from '@/lib/tap';
import { themedStyles } from '@/lib/theme';

const VIEWS = [
  { key: '3d', label: '3D' },
  { key: 'flat', label: 'From above' },
] as const;
export type MapView = (typeof VIEWS)[number]['key'];

export function MapViews({ view, onChange }: { view: MapView; onChange: (view: MapView) => void }) {
  const styles = useStyles();
  return (
    <View role="radiogroup" aria-label="How to see the map" style={styles.choices}>
      {VIEWS.map(({ key, label }) => {
        const on = key === view;
        return (
          <Pressable
            key={key}
            role="radio"
            aria-checked={on}
            onPress={() => {
              tapped();
              onChange(key);
            }}
            style={[styles.choice, on && styles.on]}
          >
            <Text style={[styles.label, on && styles.labelOn]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  choices: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: colors.borderField,
    borderRadius: radii.md,
    backgroundColor: colors.white,
    overflow: 'hidden',
  },
  choice: { flex: 1, minHeight: touch.min, alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: colors.ink },
  label: { fontFamily: type.semibold, fontSize: 14, color: colors.ink },
  labelOn: { color: colors.white },
}));
