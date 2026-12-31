// A customer in the staff app: the spaces they host at, or that this app is not for them.
import { router } from 'expo-router';
import { ActivityIndicator } from 'react-native';
import { roomLine, useHostWork } from '@/lib/host';
import { useColors } from '@/lib/theme';
import { HostRow } from './host-screen';
import { Body, Button, ErrorText } from './primitives';

export function HostPlaces() {
  const colors = useColors();
  const { data, error, reload } = useHostWork();
  if (error && !data)
    return (
      <>
        <ErrorText>{error}</ErrorText>
        <Button label="Try again" onPress={reload} />
      </>
    );
  if (!data) return <ActivityIndicator color={colors.green} />;
  if (data.length === 0)
    return (
      <Body>
        This app is for the STOR.IST team and for hosts. Use the STOR.IST app to see your things.
      </Body>
    );
  return data.map((w) => (
    <HostRow
      key={w.id}
      name={w.place_name}
      detail={
        !w.trained
          ? 'Start with the training.'
          : w.mine && w.visits.some((v) => v.status === 'asked')
            ? 'Someone asks to store with you.'
            : roomLine(w)
      }
      onPress={() => router.push({ pathname: '/host/[id]', params: { id: w.id } })}
    />
  ));
}
