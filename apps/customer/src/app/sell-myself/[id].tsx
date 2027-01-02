// Selling a thing at home yourself: in our shop first, then on your own account on eBay or another site:
// where it is posted, and that it sold. With a site chosen: what to take along to there. All sites but eBay
// share one page.
import {
  canSellMyself,
  EBAY,
  getHomePlan,
  getHomeSaleRules,
  getMyItem,
  getOwnEbay,
  getOwnEbayListing,
  homeSaleOf,
  homeSaleState,
  itemName,
  listCategories,
  listMarketplaces,
  postedOn,
  postOwnThing,
  sellOwnThing,
  marketName,
  OTHER_SITE,
  otherMarketplaces,
  OUR_SHOP,
  shippingText,
  soldText,
  takeOffOwnEbay,
  undoOwnSale,
  unlistOwnThing,
  unpostOwnThing,
  whoseThing,
  type Category,
  type HomeSaleRules,
  type MyItem,
} from '@storage/api';
import { formatCents, type Marketplace } from '@storage/core';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState, type ComponentRef } from 'react';
import type { ScrollView } from 'react-native';
import { BackScreen, goBack, SectionTitle } from '@/components/back-screen';
import { LinkRow } from '@/components/link-row';
import { OnEbay, OwnEbay, type EbayState } from '@/components/own-ebay';
import { PostAnywhere, PostIt } from '@/components/post-it';
import { Body, Button, Outcome } from '@/components/primitives';
import { HomeSaleCard, ShopForm } from '@/components/sell-in-shop';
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
    rules: HomeSaleRules;
    categories: Category[];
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
      const [item, sites, whose, rules, categories, own, onEbay, plan] = await Promise.all([
        getMyItem(supabase, id),
        listMarketplaces(supabase),
        whoseThing(supabase, id),
        getHomeSaleRules(supabase),
        listCategories(supabase),
        getOwnEbay(supabase),
        getOwnEbayListing(supabase, id),
        me ? getHomePlan(supabase, me) : null,
      ]);
      setLoaded({
        item,
        sites,
        rules,
        categories,
        mayChange: whose?.can_change ?? false,
        ebay:
          own.possible || onEbay
            ? { account: own.account, listing: onEbay, plan: plan?.unlimited ?? false }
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

  function toSite(to: string) {
    setResult(undefined);
    router.push({ pathname: '/sell-myself/[id]', params: { id, site: to } });
  }
  const toShop = () => toSite(OUR_SHOP);

  const { item, sites, rules, categories, mayChange, ebay } = loaded;
  const name = itemName(item);
  const open = mayChange && canSellMyself(item);
  const site = sites.find((s) => s.slug === slug);
  const ebaySite = sites.find((s) => s.slug === EBAY);

  if (open && slug === OUR_SHOP)
    return (
      <BackScreen title="STOR.IST shop" detail={name}>
        <ShopForm item={item} rules={rules} categories={categories} onDone={goBack} />
      </BackScreen>
    );

  if (open && site && site.slug !== EBAY)
    return (
      <BackScreen ref={page} title="Other marketplaces" detail={name}>
        <PostAnywhere
          item={item}
          sites={sites}
          onPosted={async (at) => {
            await postOwnThing(supabase, id, at);
            await reload();
          }}
        />
      </BackScreen>
    );

  if (open && site)
    return (
      <BackScreen ref={page} title={site.name} detail={name}>
        {ebay && (
          <OwnEbay
            item={item}
            site={site}
            ebay={ebay}
            onChanged={reload}
            onStep={() => page.current?.scrollTo({ y: 0, animated: false })}
            onListed={goBack}
          />
        )}
        {!(ebay?.listing || ebay?.account) && (
          <>
            {ebay && <SectionTitle>Or post it on eBay yourself</SectionTitle>}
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
  const onEbay = ebay?.listing;
  const noted = item.posts.filter((p) => !(onEbay && p.marketplace === EBAY));
  const shop = homeSaleOf(item);
  const listing = item.home_listing;
  const inShop = listing && !listing.blocked_reason ? listing : null;
  // One that fell through is old news once it is for sale again.
  const shown = shop && !(homeSaleState(shop) === 'cancelled' && inShop) ? shop : undefined;
  const sold = !!sale || (!!shop && !open);
  return (
    <BackScreen
      ref={page}
      title={sold ? 'You sold it' : 'Sell it yourself'}
      detail={name}
      onReload={reload}
    >
      {result && <Outcome text={result.text} ok={result.ok} />}
      {sale && <Body>{`${soldText(sale)}.`}</Body>}
      {shown && mayChange && (
        <HomeSaleCard
          key={shown.order_id}
          sale={shown}
          busy={busy}
          run={(a, t) => void run(a, t)}
        />
      )}
      {open && (
        <>
          <SectionTitle>In the STOR.IST shop</SectionTitle>
          {listing?.blocked_reason ? (
            <Body>{`We took it out of the shop: ${listing.blocked_reason} If you think that is a mistake, write to us.`}</Body>
          ) : inShop ? (
            <>
              <LinkRow
                label={`For sale for ${formatCents(inShop.price_cents)}`}
                detail={`With ${shippingText(inShop.shipping_cents)}. Tap to change it.`}
                onPress={toShop}
              />
              <Button
                label="Take it out of the shop"
                variant="secondary"
                disabled={busy}
                onPress={() =>
                  void run(() => unlistOwnThing(supabase, id), 'It is out of the shop.')
                }
              />
            </>
          ) : rules.open ? (
            <LinkRow
              label="Sell it in our shop"
              detail={`You set the price. The buyer pays here, and you send it to them. We keep ${rules.feeBps / 100}% of the price.`}
              onPress={toShop}
            />
          ) : (
            <Body muted>Selling from home in our shop is closed right now.</Body>
          )}
        </>
      )}

      {onEbay && (
        <OnEbay
          listing={onEbay}
          busy={busy}
          onChange={open ? () => toSite(EBAY) : undefined}
          onTakeOff={
            mayChange
              ? () => void run(() => takeOffOwnEbay(supabase, id), 'It is off eBay.')
              : undefined
          }
        />
      )}

      {noted.length > 0 && (
        <>
          <SectionTitle>{sold ? 'Take it down here' : 'Where it is posted'}</SectionTitle>
          <Body muted>
            {sold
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
          <SectionTitle>{on ? 'Post it on more sites' : 'On other sites'}</SectionTitle>
          <Body muted>
            You sell it on your own account there, so all the money is yours. We help with the words
            and photos, and keep track of where it is posted.
          </Body>
          {ebaySite && !item.posts.some((p) => p.marketplace === EBAY) && (
            <LinkRow
              label={ebaySite.name}
              detail={ebaySite.tip ?? undefined}
              onPress={() => toSite(EBAY)}
            />
          )}
          <LinkRow
            label="Other marketplaces"
            detail={`${otherMarketplaces(sites)
              .filter((s) => s.slug !== OTHER_SITE)
              .map((s) => s.name)
              .join(', ')} or somewhere else.`}
            onPress={() => toSite(OTHER_SITE)}
          />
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

      {sale && mayChange && (sale.marketplace !== OUR_SHOP || shop?.refunded_at) && (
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
