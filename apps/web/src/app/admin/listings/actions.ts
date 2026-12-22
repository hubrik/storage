'use server';
import {
  markFacebookDone,
  markFacebookPosted,
  recordFacebookSale,
  retryListing,
} from '@storage/api';
import { parseDollars } from '@storage/core';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

async function run(work: () => Promise<string>): Promise<ActionResult> {
  try {
    const message = await work();
    revalidatePath('/admin/listings');
    return { ok: true, message };
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
}

const id = (form: FormData) => z.string().uuid().parse(form.get('listing_id'));

export async function retry(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireTeam();
    await retryListing(supabase, id(form));
    return 'Trying again now.';
  });
}

export async function posted(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireTeam();
    await markFacebookPosted(supabase, id(form), String(form.get('url') ?? ''));
    return 'Saved.';
  });
}

export async function done(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return run(async () => {
    const { supabase } = await requireTeam();
    await markFacebookDone(supabase, id(form));
    return 'Done.';
  });
}

export async function facebookSale(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const price = parseDollars(String(form.get('price') ?? ''));
  if (!price) return { ok: false, message: 'Enter the price the buyer agreed.' };
  return run(async () => {
    const { supabase } = await requireTeam();
    await recordFacebookSale(supabase, {
      saleId: String(form.get('sale_id')),
      itemId: String(form.get('item_id')),
      price,
      buyerName: String(form.get('buyer_name') ?? ''),
      buyerPhone: String(form.get('buyer_phone') ?? ''),
    });
    return 'Sale recorded. The buyer pays at handover; book their collection on the Collection page.';
  });
}
