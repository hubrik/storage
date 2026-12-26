// Buying the monthly plan in the App Store. Our server asks Apple about every purchase, so nothing
// here decides what someone has. A purchase the app never gets to report reaches the server from
// Apple by itself.
import { claimApplePlan, restorePlan, settlePurchase, type PurchaseResult } from '@storage/api';
import { APPLE_PLAN_PRODUCT } from '@storage/core';
import {
  endConnection,
  ErrorCode,
  fetchProducts,
  finishTransaction,
  getAvailablePurchases,
  initConnection,
  purchaseErrorListener,
  purchaseUpdatedListener,
  requestPurchase,
  type Purchase,
} from 'expo-iap';
import { useEffect, useRef, useState } from 'react';
import type { PlanStore } from '@/lib/plan-store';
import { supabase } from '@/lib/supabase';

export const SELLS_PLAN = true;

const isOurs = (p: Purchase) => p.productId === APPLE_PLAN_PRODUCT;
const claimOf = (p: Purchase) => () => claimApplePlan(supabase, p.transactionId ?? p.id);

/** What to say when it did not go through. Nothing when they changed their mind. */
function problemWith(code: unknown): PurchaseResult | null {
  if (code === ErrorCode.UserCancelled) return null;
  if (code === ErrorCode.DeferredPayment)
    return { ok: true, text: 'Waiting for approval. Your plan starts once it is approved.' };
  return { ok: false, text: 'The App Store could not do this. Try again in a minute.' };
}

export function usePlanStore(customerId: string | undefined, onChange: () => void): PlanStore {
  const [price, setPrice] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<PlanStore['busy']>(null);
  const [result, setResult] = useState<PurchaseResult | null>(null);
  const changed = useRef(onChange);
  useEffect(() => {
    changed.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!customerId) return;
    let open = true;
    const bought = purchaseUpdatedListener((purchase) => {
      if (!isOurs(purchase) || purchase.purchaseState !== 'purchased') return;
      void settlePurchase(claimOf(purchase), () =>
        finishTransaction({ purchase, isConsumable: false }),
      )
        .then((r) => {
          if (open && r) setResult(r);
        })
        .catch(() => undefined)
        .finally(() => {
          if (!open) return;
          setBusy(null);
          changed.current();
        });
    });
    const failed = purchaseErrorListener((e) => {
      setResult(problemWith(e.code));
      setBusy(null);
    });
    void (async () => {
      try {
        await initConnection();
        const products = await fetchProducts({ skus: [APPLE_PLAN_PRODUCT], type: 'subs' });
        const plan = products?.find((p) => p.id === APPLE_PLAN_PRODUCT);
        if (open) setPrice(plan?.displayPrice);
      } catch {
        // No price: the screen says that the App Store cannot be reached.
      } finally {
        if (open) setLoading(false);
      }
    })();
    return () => {
      open = false;
      bought.remove();
      failed.remove();
      void endConnection().catch(() => undefined);
    };
  }, [customerId]);

  async function buy() {
    setBusy('buy');
    setResult(null);
    try {
      // The customer's id goes along, so that Apple can tell us whose it is. What comes of it
      // arrives at the listeners above.
      await requestPurchase({
        request: { apple: { sku: APPLE_PLAN_PRODUCT, appAccountToken: customerId } },
        type: 'subs',
      });
    } catch (e) {
      setResult(problemWith((e as { code?: unknown }).code));
      setBusy(null);
    }
  }

  async function restore() {
    setBusy('restore');
    setResult(null);
    try {
      const mine = (await getAvailablePurchases()).filter(isOurs);
      setResult(await restorePlan(mine.map(claimOf)));
      changed.current();
    } catch {
      setResult({ ok: false, text: 'Could not reach the App Store. Try again.' });
    } finally {
      setBusy(null);
    }
  }

  return { price, loading, busy, result, buy: () => void buy(), restore: () => void restore() };
}
