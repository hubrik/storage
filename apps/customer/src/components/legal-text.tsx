import type { LegalDocument } from '@storage/api';
import { legalBlocks } from '@storage/core';
import { radii } from '@storage/ui';
import { Text, View } from 'react-native';
import { Body } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { themedStyles } from '@/lib/theme';

/** The storage agreement or the privacy policy, as published in the back office. */
export function LegalText({ document: d }: { document: LegalDocument }) {
  const styles = useStyles();
  return (
    <View style={{ gap: 10 }}>
      {d.draft && (
        <Text style={styles.draft}>This is a draft for testing. A lawyer has not checked it.</Text>
      )}
      {legalBlocks(d.body).map((b, i) =>
        b.kind === 'heading' ? (
          <Text key={i} accessibilityRole="header" style={styles.heading}>
            {b.text}
          </Text>
        ) : b.kind === 'point' ? (
          <View key={i} style={styles.point}>
            <View style={styles.dot} />
            <View style={{ flex: 1 }}>
              <Body>{b.text}</Body>
            </View>
          </View>
        ) : (
          <Body key={i}>{b.text}</Body>
        ),
      )}
      <Body muted>
        Version {d.version},{' '}
        {new Date(d.published_at).toLocaleDateString('en-CA', { dateStyle: 'long' })}
      </Body>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  draft: {
    fontFamily: type.semibold,
    fontSize: 15,
    color: colors.ink,
    backgroundColor: colors.saleTint,
    borderRadius: radii.md,
    padding: 12,
  },
  heading: { fontFamily: type.bold, fontSize: 18, color: colors.ink, marginTop: 10 },
  point: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.green, marginTop: 9 },
}));
