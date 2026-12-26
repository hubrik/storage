import { radii, touch } from '@storage/ui';
import { Pressable, TextInput, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

function Icon({ d }: { d: string }) {
  const colors = useColors();
  return (
    <Svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke={colors.muted}
      strokeWidth={2}
      strokeLinecap="round"
    >
      <Path d={d} />
    </Svg>
  );
}

export function SearchField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.box}>
      <Icon d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M16 16l5 5" />
      <TextInput
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={colors.muted}
        value={value}
        onChangeText={onChange}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        style={styles.input}
      />
      {value !== '' && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear the search"
          onPress={() => onChange('')}
          style={styles.clear}
        >
          <Icon d="M6 6l12 12 M18 6L6 18" />
        </Pressable>
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 14,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: touch.min + 4,
    fontFamily: type.body,
    fontSize: 16,
    color: colors.ink,
  },
  clear: {
    width: touch.min,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
