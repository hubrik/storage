// When someone can come to a host: first the day, then the half hour.
import { getHostTimes } from '@storage/api';
import { visitDays } from '@storage/core';
import { radii, touch } from '@storage/ui';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Body, Outcome } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { supabase } from '@/lib/supabase';
import { themedStyles, useColors } from '@/lib/theme';

function Pill({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="radio"
      aria-checked={on}
      onPress={onPress}
      style={[styles.pill, on && styles.on]}
    >
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

export function VisitTimes({
  applicationId,
  timeZone,
  value,
  onChange,
}: {
  applicationId: string;
  timeZone: string;
  value?: string;
  onChange: (at: string | undefined) => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const [loaded, setLoaded] = useState<{ of: string; slots: string[] | null }>();
  const [picked, setPicked] = useState<string>();
  useEffect(() => {
    let gone = false;
    getHostTimes(supabase, applicationId).then(
      (slots) => !gone && setLoaded({ of: applicationId, slots }),
      () => !gone && setLoaded({ of: applicationId, slots: null }),
    );
    return () => {
      gone = true;
    };
  }, [applicationId]);
  const slots = loaded?.of === applicationId ? loaded.slots : undefined;
  const days = useMemo(() => visitDays(slots ?? [], timeZone), [slots, timeZone]);
  const day = days.find((d) => d.day === picked);

  if (slots === undefined) return <ActivityIndicator color={colors.green} />;
  if (slots === null) return <Outcome text="Could not load the times. Open this again." />;
  if (days.length === 0) return <Body muted>No times are open in the next three weeks.</Body>;
  return (
    <View style={{ gap: 12 }}>
      <View accessibilityRole="radiogroup" aria-label="Day" style={styles.pills}>
        {days.map((d) => (
          <Pill
            key={d.day}
            label={d.short}
            on={d.day === picked}
            onPress={() => {
              setPicked(d.day);
              onChange(undefined);
            }}
          />
        ))}
      </View>
      {day && (
        <View accessibilityRole="radiogroup" aria-label="Time" style={styles.pills}>
          {day.times.map((t) => (
            <Pill key={t.at} label={t.label} on={t.at === value} onPress={() => onChange(t.at)} />
          ))}
        </View>
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: {
    minHeight: touch.min,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: radii.md,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  on: { borderColor: colors.green, backgroundColor: colors.greenTint },
  label: { fontFamily: type.semibold, fontSize: 15, color: colors.ink },
}));
