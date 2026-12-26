import { Suspense } from 'react';
import { FooterReturns } from '../returns';
import { SearchBox, SearchBoxWithWords } from './search-box';

/** Around the shop itself: the search box, and how buying works. */
export default function BrowseLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="border-b border-line bg-white">
        <div className="mx-auto max-w-5xl px-5 py-2">
          <Suspense fallback={<SearchBox />}>
            <SearchBoxWithWords />
          </Suspense>
        </div>
      </div>
      {children}
      <p className="mx-auto max-w-5xl px-5 pt-6 text-sm text-muted">
        Everything here is stored with us. Pay online, then pick it up at a time you choose.
        <Suspense>
          <FooterReturns />
        </Suspense>
      </p>
    </>
  );
}
