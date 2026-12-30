// Whose a thing or a bin is, and giving it from one person to the team, or back.
import { giveBlocked, giveDetail, giveLabel, type GoesTo, type WhoseBin } from '@storage/api';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Confirm } from '@/components/confirm';
import { Body, Button, Outcome } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { plainError } from '@/lib/plain-error';
import { themedStyles } from '@/lib/theme';

export function WhoseThingSection({
  name,
  belongs,
  userId,
  detail,
  onGive,
}: {
  name: string;
  belongs: WhoseBin;
  userId: string;
  /** What giving it means, when that is not the same as for a thing. */
  detail?: string;
  /** Gives it, and shows it afresh. */
  onGive: (to: GoesTo) => Promise<void>;
}) {
  const styles = useStyles();
  const [to, setTo] = useState<GoesTo>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function give() {
    if (!to) return;
    setBusy(true);
    setProblem(undefined);
    try {
      await onGive(to);
    } catch (e) {
      setProblem(plainError(e));
    } finally {
      setBusy(false);
      setTo(undefined);
    }
  }

  return (
    <View style={{ gap: 10 }}>
      <Text style={styles.section}>Whose it is</Text>
      <Body>{belongs.whose ? `It belongs to ${belongs.whose}.` : 'It is yours.'}</Body>
      {problem && <Outcome text={problem} />}
      {to ? (
        <Confirm
          question={to.whose === null ? `Make ${name} yours?` : `Give ${name} to ${to.whose}?`}
          detail={detail ?? giveDetail(to, userId)}
          yes={to.whose === null ? 'Yes, make it mine' : 'Yes, give it'}
          no="Keep it as it is"
          busy={busy}
          onYes={() => void give()}
          onNo={() => setTo(undefined)}
        />
      ) : (
        belongs.goes_to.map((g) => {
          const blocked = giveBlocked(g);
          return blocked ? (
            <Body key={`${g.owner_id} ${g.shared}`} muted>
              {`${giveLabel(g)}: ${blocked}`}
            </Body>
          ) : (
            <Button
              key={`${g.owner_id} ${g.shared}`}
              label={giveLabel(g)}
              variant="secondary"
              onPress={() => {
                setProblem(undefined);
                setTo(g);
              }}
            />
          );
        })
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  section: { marginTop: 22, fontFamily: type.semibold, fontSize: 18, color: colors.ink },
}));
