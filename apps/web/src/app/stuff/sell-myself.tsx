'use client';
// Selling a thing at home yourself: in our shop first, then on your own account on eBay or another site, with
// the words and photos to take along, where it is posted, and that it sold. All sites but eBay share one part.
import { EBAY, OTHER_SITE } from '@storage/api';
import { parsePrice } from '@storage/core';
import { startTransition, useState, useTransition } from 'react';
import { control, plain, primary } from '@/components/action-form';
import { CopyButton } from '@/components/copy-button';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { Part } from '@/components/part';
import { postThing, soldThing, takeOffEbay, undoSale, unpostThing } from './actions';
import { OwnEbay, type EbayState } from './own-ebay';
import { PriceField } from './price-field';
import { SellInShop, type ShopSelling } from './sell-in-shop';

type Words = { title: string | null; description: string };
export type SiteToPost = {
  slug: string;
  name: string;
  url: string | null;
  tip: string | null;
  /** What to know when pasting the words there. */
  notes: string;
  photos: number | null;
};
export type Selling = {
  id: string;
  posts: { id: string; slug: string; name: string; typed: string | null }[];
  /** "Sold for $45 on Kijiji", once it is. */
  sold: string | null;
  /** It is at home, and not sold. */
  open: boolean;
  sites: SiteToPost[];
  /** Ready to copy, for any site and for eBay. */
  words: Words;
  ebayWords: Words;
  /** "45", and whether we estimated it. */
  price: { text: string; ours: boolean } | null;
  /** Links that download each photo, in order. */
  photos: string[];
  /** Null while eBay cannot be connected. */
  ebay: EbayState | null;
  /** They are back from connecting eBay: how that went. */
  back: 'connected' | 'failed' | 'no' | null;
  shop: ShopSelling | null;
  /** "It did not sell after all" is possible: not for what is with its buyer from our shop. */
  mayUndo: boolean;
};
const BACK: Record<NonNullable<Selling['back']>, ActionResult> = {
  connected: { ok: true, message: 'Your eBay account is connected.' },
  failed: { ok: false, message: 'Your eBay account could not be connected. Try again.' },
  no: { ok: false, message: 'Your eBay account was not connected.' },
};

const chip = (on: boolean) =>
  `min-h-11 rounded-full border px-4 text-sm font-semibold ${on ? 'border-ink bg-ink text-white' : 'border-field bg-white'}`;

export function SellMyself({ thing }: { thing: Selling }) {
  const { id, posts, sold, open, sites, shop, ebay, back } = thing;
  const [busy, start] = useTransition();
  const [message, setMessage] = useState<ActionResult>(back && BACK[back]);
  const [slug, setSlug] = useState<string | undefined>(back ? EBAY : undefined);
  const [selling, setSelling] = useState(false);
  const site = open && !selling ? sites.find((s) => s.slug === slug) : undefined;

  function done(result: ActionResult) {
    // In a transition of its own, so that it shows together with the changed page, not before it.
    startTransition(() => {
      setMessage(result);
      if (!result?.ok) return;
      setSlug(undefined);
      setSelling(false);
    });
  }
  function run(action: () => Promise<ActionResult>, stay = false) {
    setMessage(null);
    start(async () => {
      const result = await action();
      if (stay) startTransition(() => setMessage(result));
      else done(result);
    });
  }

  return (
    <Part icon="money" title={sold ? 'You sold it' : 'Sell it yourself'}>
      {sold && <p className="text-muted">{sold}.</p>}
      {shop && <SellInShop id={id} shop={shop} open={open} busy={busy} run={run} />}
      {open && (
        <>
          <h3 className="mt-6 font-semibold">On other sites</h3>
          <p className="mt-1 text-muted">
            You sell it on your own account there, so all the money is yours. We help with the words
            and photos, and keep track of where it is posted.
          </p>
        </>
      )}

      {posts.length > 0 && (
        <div className="mt-4">
          <h3 className="font-semibold">
            {sold || !open ? 'Take it down here' : 'Where it is posted'}
          </h3>
          <ul className="mt-2 flex flex-col gap-2">
            {posts.map((p) =>
              p.slug === EBAY && ebay?.listing ? (
                <OnEbay
                  key={p.id}
                  listing={ebay.listing}
                  busy={busy}
                  onChange={open && !ebay.listing.ending ? () => setSlug(EBAY) : undefined}
                  onTakeOff={() => run(() => takeOffEbay(id))}
                />
              ) : (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>{p.name}</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run(() => unpostThing(p.id))}
                    className={plain}
                  >
                    I took it off {p.name}
                  </button>
                </li>
              ),
            )}
          </ul>
        </div>
      )}

      {open && !selling && (
        <>
          <div
            role="group"
            aria-label="Where to post it"
            className="mt-4 flex flex-wrap items-center gap-2"
          >
            {sites
              .filter(
                (s) =>
                  s.slug === OTHER_SITE || (s.slug === EBAY && !posts.some((p) => p.slug === EBAY)),
              )
              .map((s) => (
                <button
                  key={s.slug}
                  type="button"
                  aria-pressed={s.slug === slug}
                  onClick={() => {
                    setMessage(null);
                    setSlug(s.slug === slug ? undefined : s.slug);
                  }}
                  className={chip(s.slug === slug)}
                >
                  {s.slug === OTHER_SITE ? 'Other marketplaces' : s.name}
                </button>
              ))}
          </div>
          {site?.slug === EBAY && ebay && (
            <OwnEbay
              id={id}
              ebay={ebay}
              words={thing.ebayWords}
              price={thing.price?.text ?? ''}
              onDone={done}
            />
          )}
          {site?.slug === EBAY && !ebay?.listing && !ebay?.account && (
            <PostOnEbay
              thing={thing}
              site={site}
              busy={busy}
              onPosted={() => run(() => postThing(id, EBAY, null))}
            />
          )}
          {site?.slug === OTHER_SITE && (
            <PostAnywhere
              thing={thing}
              busy={busy}
              onPosted={(at, typed) => run(() => postThing(id, at, typed), true)}
            />
          )}
          {site?.slug !== EBAY && (
            <button
              type="button"
              onClick={() => {
                setMessage(null);
                setSelling(true);
              }}
              className={`mt-4 ${posts.length > 0 ? primary : plain}`}
            >
              {posts.length > 0 ? 'It sold' : 'It sold already'}
            </button>
          )}
        </>
      )}
      {open && selling && (
        <SoldForm
          thing={thing}
          busy={busy}
          onSold={(price, at, typed) => run(() => soldThing(id, price, at, typed))}
          onCancel={() => setSelling(false)}
        />
      )}
      {sold && thing.mayUndo && (
        <button
          type="button"
          disabled={busy}
          onClick={() => run(() => undoSale(id))}
          className={`mt-4 ${plain}`}
        >
          It did not sell after all
        </button>
      )}
      <div className="mt-3 empty:hidden">
        <FormMessage state={message} />
      </div>
    </Part>
  );
}

/** It is on their own eBay, put there from here. */
function OnEbay({
  listing,
  busy,
  onChange,
  onTakeOff,
}: {
  listing: NonNullable<EbayState['listing']>;
  busy: boolean;
  onChange?: () => void;
  onTakeOff: () => void;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2">
      <span>
        <a href={listing.url} target="_blank" rel="noopener noreferrer" className="underline">
          eBay
        </a>
        , {listing.ending ? 'and we are taking it off.' : listing.terms}
        {listing.error && <span className="block text-sm text-danger">{listing.error}</span>}
      </span>
      <span className="flex flex-wrap gap-2">
        {onChange && (
          <button type="button" disabled={busy} onClick={onChange} className={plain}>
            Change it
          </button>
        )}
        <button type="button" disabled={busy} onClick={onTakeOff} className={plain}>
          Take it off eBay
        </button>
      </span>
    </li>
  );
}

function SiteName({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm font-semibold">Name of the site</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={40}
        className={control}
      />
    </label>
  );
}

function ToCopy({ what, text, show = text }: { what: string; text: string; show?: string }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-lg border border-line p-3">
      <p className="w-full break-words whitespace-pre-line">{show}</p>
      <CopyButton text={text} what={`the ${what}`} />
    </div>
  );
}

function CopyWords({ thing, words }: { thing: Selling; words: Words }) {
  const { price } = thing;
  return (
    <>
      <h3 className="font-semibold">1. Copy the words</h3>
      <p className="text-sm text-muted">Read them first, because your own notes are in them.</p>
      {words.title && <ToCopy what="title" text={words.title} />}
      {words.description && <ToCopy what="description" text={words.description} />}
      {price && (
        <ToCopy
          what="price"
          text={price.text}
          show={`$${price.text}${price.ours ? ', our estimate' : ''}`}
        />
      )}
    </>
  );
}

function SavePhotos({ photos }: { photos: string[] }) {
  return (
    <>
      <h3 className="mt-2 font-semibold">2. Save the photos</h3>
      {photos.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {photos.map((href, n) => (
            <li key={href}>
              <a href={href} className={`inline-flex items-center ${plain}`}>
                Save photo {n + 1}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">It has no photos yet. Buyers want to see it.</p>
      )}
    </>
  );
}

const HOW = 'Use your own account. You answer the buyers, and hand it over or mail it yourself.';

function OpenSite({ site }: { site: SiteToPost }) {
  return site.url ? (
    <a
      href={site.url}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center ${primary}`}
    >
      Open {site.name}
    </a>
  ) : null;
}

function PostOnEbay({
  thing,
  site,
  busy,
  onPosted,
}: {
  thing: Selling;
  site: SiteToPost;
  busy: boolean;
  onPosted: () => void;
}) {
  return (
    <div className="mt-4 flex flex-col gap-3">
      {thing.ebay && <h3 className="mt-2 font-semibold">Or post it on eBay yourself</h3>}
      {site.tip && <p>{site.tip}</p>}
      <CopyWords thing={thing} words={thing.ebayWords} />
      <SavePhotos photos={thing.photos.slice(0, site.photos ?? undefined)} />
      <h3 className="mt-2 font-semibold">3. Post it on eBay</h3>
      <p className="text-sm text-muted">{HOW}</p>
      <div className="flex flex-wrap gap-3">
        <OpenSite site={site} />
        <button type="button" disabled={busy} onClick={onPosted} className={plain}>
          I posted it
        </button>
      </div>
    </div>
  );
}

/** On any of the other sites: the same words and photos for all of them, and then a button for each. */
function PostAnywhere({
  thing,
  busy,
  onPosted,
}: {
  thing: Selling;
  busy: boolean;
  onPosted: (slug: string, typed: string | null) => void;
}) {
  const { posts, sites } = thing;
  const elsewhere = posts.filter((p) => p.slug === OTHER_SITE);
  return (
    <div className="mt-4 flex flex-col gap-3">
      <CopyWords thing={thing} words={thing.words} />
      <SavePhotos photos={thing.photos} />
      <h3 className="mt-2 font-semibold">3. Post it</h3>
      <p className="text-sm text-muted">{HOW}</p>
      <ul aria-label="Other marketplaces" className="flex flex-col gap-3">
        {sites
          .filter((s) => s.slug !== EBAY && s.slug !== OTHER_SITE)
          .map((s) => (
            <li key={s.slug} className="flex flex-col gap-3 rounded-lg border border-line p-3">
              <div>
                <h4 className="font-semibold">{s.name}</h4>
                {s.tip && <p className="text-sm text-muted">{s.tip}</p>}
              </div>
              {posts.some((p) => p.slug === s.slug) ? (
                <p className="font-semibold">You posted it here.</p>
              ) : (
                <>
                  {s.notes && <p className="text-sm text-muted">{s.notes}</p>}
                  <div className="flex flex-wrap gap-3">
                    <OpenSite site={s} />
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`I posted it on ${s.name}`}
                      onClick={() => onPosted(s.slug, null)}
                      className={plain}
                    >
                      I posted it
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        <li className="flex flex-col gap-3 rounded-lg border border-line p-3">
          <div>
            <h4 className="font-semibold">Somewhere else</h4>
            <p className="text-sm text-muted">Another site, a group or a yard sale.</p>
          </div>
          {elsewhere.map((p) => (
            <p key={p.id} className="font-semibold">
              You posted it on {p.name}.
            </p>
          ))}
          <Elsewhere
            key={elsewhere.length}
            busy={busy}
            onPosted={(typed) => onPosted(OTHER_SITE, typed)}
          />
        </li>
      </ul>
    </div>
  );
}

function Elsewhere({ busy, onPosted }: { busy: boolean; onPosted: (typed: string) => void }) {
  const [name, setName] = useState('');
  return (
    <>
      <SiteName value={name} onChange={setName} />
      <button
        type="button"
        disabled={busy || !name.trim()}
        onClick={() => onPosted(name.trim())}
        className={`self-start ${plain}`}
      >
        I posted it
      </button>
    </>
  );
}

function SoldForm({
  thing,
  busy,
  onSold,
  onCancel,
}: {
  thing: Selling;
  busy: boolean;
  onSold: (price: number | null, slug: string | null, typed: string | null) => void;
  onCancel: () => void;
}) {
  const { posts, sites } = thing;
  // Where it is posted first: it most likely sold there.
  const choices = [
    ...posts.map((p) => ({ key: p.id, name: p.name, slug: p.slug, typed: p.typed })),
    ...sites
      .filter((s) => s.slug === OTHER_SITE || !posts.some((p) => p.slug === s.slug))
      .map((s) => ({ key: s.slug, name: s.name, slug: s.slug, typed: null })),
  ];
  const [where, setWhere] = useState(posts.length === 1 ? posts[0]!.id : '');
  const [price, setPrice] = useState('');
  const [name, setName] = useState('');
  const cents = parsePrice(price, 0);
  const wrong = price.trim() !== '' && cents == null;
  const other = where === OTHER_SITE;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (wrong) return;
        const at = choices.find((c) => c.key === where);
        const typed = other ? name.trim() || null : (at?.typed ?? null);
        onSold(cents, !at || (other && !typed) ? null : at.slug, typed);
      }}
      className="mt-4 flex flex-col gap-4"
    >
      <PriceField label="What it sold for" text={price} onChange={setPrice} min={0} optional />
      <label className="flex flex-col gap-1">
        <span className="text-sm font-semibold">Where it sold</span>
        <select value={where} onChange={(e) => setWhere(e.target.value)} className={control}>
          <option value="">Not said</option>
          {choices.map((c) => (
            <option key={c.key} value={c.key}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {other && <SiteName value={name} onChange={setName} />}
      <p className="text-sm text-muted">
        It leaves its place and moves to Sold on My stuff. The money is between you and the buyer.
      </p>
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy || wrong} className={primary}>
          It sold
        </button>
        <button type="button" onClick={onCancel} className={plain}>
          Cancel
        </button>
      </div>
    </form>
  );
}
