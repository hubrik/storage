// Selling a thing at home yourself, on your own account on another site: where to post it, where it is
// posted, and that it sold. With a site chosen: what to take along to there.
import {
  canSellMyself,
  EBAY,
  getHomePlan,
  getMyItem,
  getOwnEbay,
  getOwnEbayListing,
  itemName,
  listMarketplaces,
  postedOn,
  postOwnThing,
  sellOwnThing,
  marketName,
  soldText,
  takeOffOwnEbay,
  undoOwnSale,
  unpostOwnThing,
  whoseThing,
  type MyItem,
} from '@storage/api';
import type { Marketplace } from '@storage/core';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState, type ComponentRef } from 'react';
import type { ScrollView } from 'react-native';
import { BackScreen, goBack, SectionTitle } from '@/components/back-screen';
import { LinkRow } from '@/components/link-row';
import { OnEbay, OwnEbay, type EbayState } from '@/components/own-ebay';
import { PostIt } from '@/components/post-it';
import { Body, Button, Outcome } from '@/components/primitives';
import { SoldForm } from '@/components/sell-myself';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function SellMyselfScreen() {
  const { id, site: slug } = useLocalSearchParams<{ id: string; site?: string }>();
  const me = useSession().profile?.id;
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  const [loaded, setLoaded] = useState<{
    item: MyItem;
    sites: Marketplace[];
    mayChange: boolean;
    /** Null while eBay cannot be connected. */
    ebay: EbayState | null;
  }>();
  const [problem, setProblem] = useState<string>();
  const [selling, setSelling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; ok?: boolean }>();

  const reload = useCallback(async () => {
    try {
      const [item, sites, whose, own, listing, plan] = await Promise.all([
        getMyItem(supabase, id),
        listMarketplaces(supabase),
        whoseThing(supabase, id),
        getOwnEbay(supabase),
        getOwnEbayListing(supabase, id),
        me ? getHomePlan(supabase, me) : null,
      ]);
      setLoaded({
        item,
        sites,
        mayChange: whose?.can_change ?? false,
        ebay:
          own.possible || listing
            ? { account: own.account, listing, plan: plan?.unlimited ?? false }
            : null,
      });
      setProblem(undefined);
    } catch {
      setProblem('Could not open this. Check your connection.');
    }
  }, [id, me]);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true);
    setResult(undefined);
    try {
      await action();
      setSelling(false);
      await reload();
      setResult({ text: done, ok: true });
    } catch (e) {
      setResult({ text: plainError(e) });
    } finally {
      setBusy(false);
      page.current?.scrollTo({ y: 0, animated: false });
    }
  }

  if (!loaded)
    return (
      <BackScreen title="Sell it yourself" loading={!problem} problem={problem} onReload={reload} />
    );

  const { item, sites, mayChange, ebay } = loaded;
  const name = itemName(item);
  const open = mayChange && canSellMyself(item);
  const site = sites.find((s) => s.slug === slug);

  if (open && site)
    return (
      <BackScreen ref={page} title={site.name} detail={name}>
        {site.slug === EBAY && ebay && (
          <OwnEbay
            item={item}
            site={site}
            ebay={ebay}
            onChanged={reload}
            onStep={() => page.current?.scrollTo({ y: 0, animated: false })}
            onListed={goBack}
          />
        )}
        {!(site.slug === EBAY && (ebay?.listing || ebay?.account)) && (
          <>
            {site.slug === EBAY && ebay && <SectionTitle>Or post it on eBay yourself</SectionTitle>}
            <PostIt
              item={item}
              site={site}
              onPosted={async (at) => {
                await postOwnThing(supabase, id, at);
                goBack();
              }}
            />
          </>
        )}
      </BackScreen>
    );

  if (open && selling)
    return (
      <BackScreen ref={page} title={`Sold ${name}?`}>
        {result && <Outcome text={result.text} ok={result.ok} />}
        <SoldForm
          item={item}
          sites={sites}
          busy={busy}
          onCancel={() => setSelling(false)}
          onSold={(sale) =>
            void run(
              () => sellOwnThing(supabase, id, sale),
              'Well done. It is under Sold on My stuff now.',
            )
          }
        />
      </BackScreen>
    );

  const sale = item.own_sale;
  const on = postedOn(item);
  const listing = ebay?.listing;
  const noted = item.posts.filter((p) => !(listing && p.marketplace === EBAY));
  return (
    <BackScreen
      ref={page}
      title={sale ? 'You sold it' : 'Sell it yourself'}
      detail={name}
      onReload={reload}
    >
      {result && <Outcome text={result.text} ok={result.ok} />}
      {sale && <Body>{`${soldText(sale)}.`}</Body>}
      {!sale && !on && (
        <Body>
          You sell it on your own account, so all the money is yours. We help with the words and
          photos, and keep track of where it is posted.
        </Body>
      )}

      {listing && (
        <OnEbay
          listing={listing}
          busy={busy}
          onChange={
            open
              ? () => {
                  setResult(undefined);
                  router.push({ pathname: '/sell-myself/[id]', params: { id, site: EBAY } });
                }
              : undefined
          }
          onTakeOff={
            mayChange
              ? () => void run(() => takeOffOwnEbay(supabase, id), 'It is off eBay.')
              : undefined
          }
        />
      )}

      {noted.length > 0 && (
        <>
          <SectionTitle>{sale ? 'Take it down here' : 'Where it is posted'}</SectionTitle>
          <Body muted>
            {sale
              ? 'It is still posted here. Delete it on that site, then tap it.'
              : 'Did you delete it on a site? Then tap it here too.'}
          </Body>
          {noted.map((p) => (
            <Button
              key={p.id}
              label={`I took it off ${marketName(p)}`}
              variant="secondary"
              disabled={busy || !mayChange}
              onPress={() =>
                void run(() => unpostOwnThing(supabase, p.id), `It is off ${marketName(p)}.`)
              }
            />
          ))}
        </>
      )}

      {open && on !== '' && (
        <Button
          label="It sold"
          disabled={busy}
          onPress={() => {
            setResult(undefined);
            setSelling(true);
          }}
        />
      )}

      {open && (
        <>
          <SectionTitle>
            {on ? 'Post it on more sites' : 'Where do you want to post it?'}
          </SectionTitle>
          {sites
            .filter((s) => !s.post_url || !item.posts.some((p) => p.marketplace === s.slug))
            .map((s) => (
              <LinkRow
                key={s.slug}
                label={s.name}
                detail={s.tip ?? 'Another site, a group or a yard sale.'}
                onPress={() => {
                  setResult(undefined);
                  router.push({
                    pathname: '/sell-myself/[id]',
                    params: { id, site: s.slug },
                  });
                }}
              />
            ))}
          {!on && (
            <Button
              label="It sold already"
              variant="secondary"
              onPress={() => {
                setResult(undefined);
                setSelling(true);
              }}
            />
          )}
        </>
      )}

      {sale && mayChange && (
        <Button
          label="It did not sell after all"
          variant="secondary"
          busy={busy}
          onPress={() =>
            void run(() => undoOwnSale(supabase, id), 'It is back on your list, where it was.')
          }
        />
      )}
      {!mayChange && <Body muted>This is not yours to sell. Ask its owner.</Body>}
    </BackScreen>
  );
}
