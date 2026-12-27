// We come to the door for their things.
import { useLocalSearchParams } from 'expo-router';
import { BookIn } from '@/components/book-in';

export default function BookPickupScreen() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  return <BookIn withList={from === 'add'} />;
}
