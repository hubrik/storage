// The heading of a part of a thing's page, with an icon before it.
import { Text, View } from 'react-native';
import { LineIcon, type LineIconName } from '@/components/line-icon';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

export function PartHeading({ icon, title }: { icon: LineIconName; title: string }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <LineIcon name={icon} color={colors.green} />
      <Text style={styles.title}>{title}</Text>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  row: { marginTop: 22, flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontFamily: type.semibold, fontSize: 18, color: colors.ink },
}));
