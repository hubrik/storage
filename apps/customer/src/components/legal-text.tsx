import type { LegalDocument } from '@storage/api';
import { legalBlocks, legalSpans } from '@storage/core';
import { radii } from '@storage/ui';
import * as WebBrowser from 'expo-web-browser';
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
              <Body>
                <Words text={b.text} />
              </Body>
            </View>
          </View>
        ) : (
          <Body key={i}>
            <Words text={b.text} />
          </Body>
        ),
      )}
      <Body muted>
        Version {d.version},{' '}
        {new Date(d.published_at).toLocaleDateString('en-CA', { dateStyle: 'long' })}
      </Body>
    </View>
  );
}

/** Goes inside a text, so it takes its colour and size. */
function Words({ text }: { text: string }) {
  const styles = useStyles();
  return legalSpans(text).map((s, i) =>
    s.href ? (
      <Text
        key={i}
        accessibilityRole="link"
        style={styles.link}
        onPress={() => void WebBrowser.openBrowserAsync(s.href!)}
      >
        {s.text}
      </Text>
    ) : (
      <Text key={i} style={s.bold ? styles.bold : styles.plain}>
        {s.text}
      </Text>
    ),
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
  plain: { color: colors.ink },
  bold: { fontFamily: type.semibold, color: colors.ink },
  link: { fontFamily: type.semibold, color: colors.ink, textDecorationLine: 'underline' },
  heading: { fontFamily: type.bold, fontSize: 18, color: colors.ink, marginTop: 10 },
  point: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.green, marginTop: 9 },
}));
