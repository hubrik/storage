import { BookIn, type PageProps } from './book-in';

/** We come and get things. The same as Pick up in the app. */
export default function PickupsPage({ searchParams }: PageProps) {
  return <BookIn searchParams={searchParams} />;
}
