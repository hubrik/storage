// What a place is, line by line. Tapping a line opens the way to change it, right there.
import { GIVE_BIN_DETAIL, type BinOwner, type GoesTo, type WhoseBin } from '@storage/api';
import { isRoom, PLACE_KIND, placeSizeText, type OwnPlace } from '@storage/core';
import { View } from 'react-native';
import { Confirm } from '@/components/confirm';
import { FactLine } from '@/components/fact-line';
import { ChangePlaceSize } from '@/components/place-size';
import { Body, Button } from '@/components/primitives';
import { Pill } from '@/components/shop-filters';
import { WhoseThingSection } from '@/components/whose-thing';

export type PlaceFact = 'size' | 'label' | 'kind' | 'floor' | 'sees' | 'whose';

export function PlaceFacts({
  place,
  canChange,
  open,
  onOpen,
  busy,
  onSized,
  onScan,
  becomes,
  onBecome,
  floors,
  onFloor,
  team,
  isOwner,
  askShare,
  onAskShare,
  onShare,
  binOwner,
  belongs,
  userId,
  onGive,
}: {
  place: OwnPlace;
  canChange: boolean;
  open?: PlaceFact;
  onOpen: (fact?: PlaceFact) => void;
  busy: boolean;
  onSized: () => Promise<void>;
  /** To the page that puts a label on it. */
  onScan: () => void;
  /** What an area or a floor can be turned into. */
  becomes: 'floor' | 'locker' | null;
  onBecome: () => void;
  /** Of a floor: all of them, from the top down. */
  floors: OwnPlace[];
  onFloor: (up: boolean) => void;
  /** The name of the team. */
  team?: string | null;
  /** Whether it is in their own account, and not in someone else's. */
  isOwner: boolean;
  /** Whether they are being asked if they are sure about sharing it, or not any more. */
  askShare: boolean;
  onAskShare: () => void;
  onShare: () => void;
  /** Of a bin in a shared space that belongs to one person. */
  binOwner?: BinOwner;
  /** Who it can go to, once that is asked for. Without it, whose it is can only be read. */
  belongs?: WhoseBin | 'may-ask';
  userId: string;
  onGive: (to: GoesTo) => Promise<void>;
}) {
  const line = (fact: PlaceFact, can = canChange) => ({
    open: open === fact,
    onPress: can ? () => onOpen(open === fact ? undefined : fact) : undefined,
  });
  const size = placeSizeText(place.kind, place);
  const at = floors.findIndex((f) => f.id === place.id);
  const teams = team ?? 'My team';
  return (
    <View>
      {(size || canChange) && (
        <FactLine label="Size" value={size} {...line('size')}>
          <ChangePlaceSize place={place} onChanged={onSized} onCancel={() => onOpen()} />
        </FactLine>
      )}
      {(place.label || canChange) && (
        <FactLine label="Label" value={place.label ? 'On it' : null} {...line('label')}>
          <Body muted>
            {place.label
              ? 'You can put a new one on it. The old one stops working then.'
              : 'Stick a label on it, and a scan shows what is in here.'}
          </Body>
          <Button
            label={place.label ? 'Change the label' : 'Scan a label'}
            icon="scan"
            variant="secondary"
            onPress={onScan}
          />
        </FactLine>
      )}
      {place.kind !== 'site' && place.kind !== 'bin' && (
        <FactLine
          label="What it is"
          value={PLACE_KIND[place.kind]}
          {...line('kind', canChange && !!becomes)}
        >
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(['locker', 'floor'] as const).map((kind) => (
              <Pill
                key={kind}
                label={PLACE_KIND[kind]}
                on={place.kind === kind}
                onPress={() => (place.kind === kind ? onOpen() : !busy && onBecome())}
              />
            ))}
          </View>
          <Body muted>Everything in it stays where it is.</Body>
        </FactLine>
      )}
      {floors.length > 1 && at >= 0 && (
        <FactLine
          label="Which floor"
          value={
            at === 0
              ? 'The top one'
              : at === floors.length - 1
                ? 'The lowest one'
                : `Under ${floors[at - 1]!.name}`
          }
          {...line('floor')}
        >
          {at > 0 && (
            <Button
              label="Move it up a floor"
              icon="up"
              variant="secondary"
              busy={busy}
              onPress={() => onFloor(true)}
            />
          )}
          {at < floors.length - 1 && (
            <Button
              label="Move it down a floor"
              icon="down"
              variant="secondary"
              busy={busy}
              onPress={() => onFloor(false)}
            />
          )}
        </FactLine>
      )}
      {isRoom(place.kind) && (isOwner || place.shared) && (
        <FactLine
          label="Who sees it"
          value={place.shared ? teams : 'Only me'}
          {...line('sees', canChange && isOwner)}
        >
          {askShare ? (
            <Confirm
              question={
                place.shared
                  ? `Make ${place.name} only yours?`
                  : `Share ${place.name} with your team?`
              }
              detail={
                place.shared
                  ? 'Your team stops seeing it and everything in it, except people you let see everything. What belongs to someone else stays on their own list.'
                  : `It belongs to ${team ?? 'your team'} then, with everything of yours in it. Everyone on the team sees it, and those who manage can change it. Your account still pays for the plan, and money from sales comes to you.`
              }
              yes={place.shared ? 'Yes, only mine' : 'Yes, share it'}
              no="Keep it as it is"
              busy={busy}
              onYes={onShare}
              onNo={() => onOpen()}
            />
          ) : (
            <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {[false, true].map((shared) => (
                  <Pill
                    key={String(shared)}
                    label={shared ? teams : 'Only me'}
                    on={place.shared === shared}
                    onPress={() => (place.shared === shared ? onOpen() : onAskShare())}
                  />
                ))}
              </View>
              <Body muted>With your team, everyone on it sees what is in here.</Body>
            </>
          )}
        </FactLine>
      )}
      {place.kind === 'bin' && place.shared && (
        <FactLine
          label="Whose it is"
          value={binOwner ? (binOwner.whose ?? 'Mine') : teams}
          {...line('whose', !!belongs)}
        >
          {belongs && belongs !== 'may-ask' && (
            <WhoseThingSection
              bare
              name={place.name}
              belongs={belongs}
              userId={userId}
              detail={GIVE_BIN_DETAIL}
              onGive={onGive}
            />
          )}
        </FactLine>
      )}
    </View>
  );
}
