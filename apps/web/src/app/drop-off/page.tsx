import { BookIn, type PageProps } from '../pickups/book-in';

/** The customer brings things to us. The same as Drop off in the app. */
export default function DropOffPage({ searchParams }: PageProps) {
  return <BookIn dropOff searchParams={searchParams} />;
}
