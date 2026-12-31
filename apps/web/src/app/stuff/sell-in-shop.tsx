'use client';
// Selling a thing at home in our own shop: what buyers read, the price and the shipping; and once it is
// sold, where to send it and that it is on its way.
import {
  addressLines,
  homeSaleState,
  homeSaleWords,
  homeSellerGets,
  shippingText,
  type Category,
  type HomeListing,
  type HomeSale,
  type HomeSaleRules,
} from '@storage/api';
import { conditionInfo, formatCents, ITEM_CONDITIONS, parsePrice, priceText } from '@storage/core';
import Link from 'next/link';
import { useState } from 'react';
import { control, danger, plain, primary } from '@/components/action-form';
import { CopyButton } from '@/components/copy-button';
import type { ActionResult } from '@/components/form-message';
import { cancelHomeSale, listInShop, sendHomeSale, takeOutOfShop } from './actions';
import { PriceField } from './price-field';

export type ShopSelling = {
  rules: HomeSaleRules;
  listing: HomeListing | null;
  /** The last time it sold there. */
  sale: HomeSale | null;
  start: { title: string; description: string; price: number | null; shipping: number | null };
  category: string | null;
  condition: string | null;
  categories: Category[];
  photos: number;
};

type Run = (action: () => Promise<ActionResult>) => void;

export function SellInShop({
  id,
  shop,
  open,
  busy,
  run,
}: {
  id: string;
  shop: ShopSelling;
  /** It can be put in the shop. */
  open: boolean;
  busy: boolean;
  run: Run;
}) {
  const { listing, sale, rules } = shop;
  const [editing, setEditing] = useState(false);
  // One that fell through is old news once it is for sale again.
  const shown = sale && !(homeSaleState(sale) === 'cancelled' && listing) ? sale : null;
  return (
    <section aria-label="STOR.IST shop" className="mt-4 rounded-xl border border-line p-4">
      <h3 className="font-semibold">In the STOR.IST shop</h3>
      {shown && <Sold sale={shown} busy={busy} run={run} />}
      {listing?.blocked_reason && (
        <p className="mt-2">
          We took it out of the shop: {listing.blocked_reason} If you think that is a mistake, write
          to us.
        </p>
      )}
      {open &&
        !listing?.blocked_reason &&
        (editing ? (
          <ShopForm
            id={id}
            shop={shop}
            busy={busy}
            run={(action) => {
              run(async () => {
                const result = await action();
                if (result?.ok) setEditing(false);
                return result;
              });
            }}
            onCancel={() => setEditing(false)}
          />
        ) : listing ? (
          <>
            <p className="mt-2">
              For sale for {formatCents(listing.price_cents)},{' '}
              {shippingText(listing.shipping_cents)}.{' '}
              <Link href={`/items/${id}`} className="font-semibold text-green underline">
                See it in the shop
              </Link>
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              <button type="button" onClick={() => setEditing(true)} className={plain}>
                Change it
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => takeOutOfShop(id))}
                className={plain}
              >
                Take it out of the shop
              </button>
            </div>
          </>
        ) : rules.open ? (
          <>
            <p className="mt-2 text-muted">
              You set the price. The buyer pays here, and you send it to them. We keep{' '}
              {rules.feeBps / 100}% of the price.
            </p>
            <button type="button" onClick={() => setEditing(true)} className={`mt-3 ${primary}`}>
              Sell it in our shop
            </button>
          </>
        ) : (
          <p className="mt-2 text-muted">Selling from home in our shop is closed right now.</p>
        ))}
    </section>
  );
}

function ShopForm({
  id,
  shop,
  busy,
  run,
  onCancel,
}: {
  id: string;
  shop: ShopSelling;
  busy: boolean;
  run: Run;
  onCancel: () => void;
}) {
  const { rules, start, listing } = shop;
  const [title, setTitle] = useState(start.title);
  const [description, setDescription] = useState(start.description);
  const [category, setCategory] = useState(shop.category ?? '');
  const [condition, setCondition] = useState(shop.condition ?? '');
  const [price, setPrice] = useState(start.price === null ? '' : priceText(start.price));
  const [shipping, setShipping] = useState(
    start.shipping === null ? '' : priceText(start.shipping),
  );
  const asks = parsePrice(price, rules.minPrice);
  const ships = parsePrice(shipping, 0);
  const grade = ITEM_CONDITIONS.find((c) => c.key === condition);
  if (shop.photos === 0)
    return (
      <>
        <p className="mt-2">Add a photo first. Buyers want to see it.</p>
        <button type="button" onClick={onCancel} className={`mt-3 ${plain}`}>
          Cancel
        </button>
      </>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (asks == null || ships == null || !grade) return;
        run(() =>
          listInShop({
            id,
            title,
            description,
            category,
            condition: grade.key,
            price: asks,
            shipping: ships,
          }),
        );
      }}
      className="mt-3 flex flex-col gap-4"
    >
      <label className="flex flex-col gap-1 text-sm font-semibold">
        What it is
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          maxLength={120}
          className={control}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        What buyers should know
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={4000}
          rows={5}
          aria-describedby="buyers-read"
          className={`${control} py-2`}
        />
      </label>
      <p id="buyers-read" className="-mt-2 text-sm text-muted">
        Everyone can read this and see all its photos. Take out notes that are only for you.
      </p>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Kind of thing
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          required
          className={control}
        >
          <option value="">Choose one</option>
          {shop.categories.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-col gap-1">
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Its condition
          <select
            value={condition}
            onChange={(e) => setCondition(e.target.value)}
            required
            className={control}
          >
            <option value="">Choose one</option>
            {ITEM_CONDITIONS.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        {grade && <p className="text-sm text-muted">{conditionInfo(grade.key).meaning}</p>}
      </div>
      <PriceField label="Your price" text={price} onChange={setPrice} min={rules.minPrice} />
      <PriceField
        label="What shipping costs the buyer"
        text={shipping}
        onChange={setShipping}
        min={0}
      />
      <p className="-mt-2 text-sm text-muted">
        To anywhere in Canada. Look up the price at Canada Post, or type 0 if you pay it.
      </p>
      {asks != null && ships != null && (
        <p className="rounded-xl bg-green-tint p-3">
          The buyer pays {formatCents(asks + ships)}. You get{' '}
          <strong>{formatCents(homeSellerGets(asks, ships, rules.feeBps))}</strong>, after our fee
          of {formatCents(asks + ships - homeSellerGets(asks, ships, rules.feeBps))}.
        </p>
      )}
      <p className="text-sm text-muted">
        When it sells, you pack it and send it within {rules.shipDays} days. You are paid once it
        has arrived. If you do not send it, or it is not as you say here, the buyer gets their money
        back.
      </p>
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy || asks == null || ships == null} className={primary}>
          {listing ? 'Save' : 'Put it in the shop'}
        </button>
        <button type="button" onClick={onCancel} className={plain}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Sold({ sale, busy, run }: { sale: HomeSale; busy: boolean; run: Run }) {
  const state = homeSaleState(sale);
  const words = homeSaleWords(sale);
  const [carrier, setCarrier] = useState(sale.carrier ?? '');
  const [tracking, setTracking] = useState(sale.tracking ?? '');
  const [calling, setCalling] = useState(false);
  const [reason, setReason] = useState('');
  const going = state === 'to_send' || (state === 'problem' && !sale.shipped_at);
  const address = sale.ship_to ? addressLines(sale.ship_to) : [];
  return (
    <div className="mt-2 flex flex-col items-start gap-3">
      <div>
        <p className="font-semibold">{words.title}</p>
        <p className="mt-1">{words.next}</p>
        {sale.problem && state === 'problem' && (
          <p className="mt-2 rounded-xl bg-sale-tint p-3 whitespace-pre-line">{sale.problem}</p>
        )}
      </div>
      {(going || state === 'sent' || state === 'problem') && address.length > 0 && (
        <div className="flex w-full flex-col items-start gap-2 rounded-lg border border-line p-3">
          <p className="text-sm font-semibold">Send it to</p>
          <address className="not-italic">
            {address.map((line) => (
              <span key={line} className="block">
                {line}
              </span>
            ))}
          </address>
          <CopyButton text={address.join('\n')} what="the address" />
        </div>
      )}
      {(going || state === 'sent') && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(() => sendHomeSale(sale.order_id, carrier, tracking));
          }}
          className="flex w-full flex-col items-start gap-3"
        >
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Who carries it
            <input
              value={carrier}
              onChange={(e) => setCarrier(e.target.value)}
              placeholder="Canada Post"
              maxLength={60}
              className={control}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Tracking number, if there is one
            <input
              value={tracking}
              onChange={(e) => setTracking(e.target.value)}
              maxLength={100}
              autoComplete="off"
              className={control}
            />
          </label>
          <button type="submit" disabled={busy} className={going ? primary : plain}>
            {going ? 'I sent it' : 'Save the tracking number'}
          </button>
        </form>
      )}
      {(going || state === 'problem') &&
        (calling ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() => cancelHomeSale(sale.order_id, reason));
            }}
            className="flex w-full flex-col items-start gap-3"
          >
            <label className="flex w-full flex-col gap-1 text-sm font-semibold">
              Why? The buyer reads this.
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
                maxLength={300}
                className={control}
              />
            </label>
            <p className="text-sm">
              The buyer gets all of {formatCents(sale.price_cents + sale.shipping_cents)} back. This
              cannot be undone.
            </p>
            <div className="flex flex-wrap gap-3">
              <button type="submit" disabled={busy} className={danger}>
                Give the money back
              </button>
              <button type="button" onClick={() => setCalling(false)} className={plain}>
                Do not cancel
              </button>
            </div>
          </form>
        ) : (
          <button type="button" onClick={() => setCalling(true)} className={plain}>
            {going ? 'I cannot send it' : 'Give the buyer their money back'}
          </button>
        ))}
    </div>
  );
}
