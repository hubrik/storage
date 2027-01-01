'use server';
import { updateSettings } from '@storage/api';
import { parseDollars } from '@storage/core';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/components/form-message';
import { requireTeam } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';

const dollars = (label: string) =>
  z.string().transform((v, ctx) => {
    const cents = parseDollars(v);
    if (cents === null) {
      ctx.addIssue({ code: 'custom', message: `${label}: give an amount in dollars` });
      return z.NEVER;
    }
    return cents;
  });
const percent = (label: string) =>
  z.coerce
    .number({ message: `${label}: give a percentage` })
    .min(0)
    .max(100)
    .transform((p) => Math.round(p * 100));

const noticeDays = z.coerce
  .number({ message: 'Notice: whole days' })
  .int('Notice: whole days')
  .min(1, 'Notice: at least 1 day')
  .max(365, 'Notice: at most 365 days');

const formSchema = z.object({
  bin_price: dollars('Bin price'),
  oversized_price: dollars('Oversized price'),
  shelf_price: dollars('Locker price'),
  intake_fee: dollars('Intake fee'),
  bin_intake_fee: dollars('Intake fee for a packed bin'),
  commission: percent('Commission'),
  payout_minimum: dollars('Payout minimum'),
  privacy_email: z
    .union([z.literal(''), z.email('Email for privacy questions: give a valid email')])
    .transform((v) => v || null),
  minimum_price: dollars('Lowest price').refine((c) => c >= 100, 'Lowest price: at least $1'),
  return_window_days: z.coerce.number().int().min(0).max(365),
  home_plan_price: dollars('Unlimited plan').refine((c) => c >= 100, 'Unlimited plan: at least $1'),
  free_rooms: z.coerce.number().int().min(0, 'Free rooms: a whole number').max(1000),
  free_things: z.coerce.number().int().min(0, 'Free things: a whole number').max(100000),
  host_max_bins: z.coerce.number().int().min(1, 'Bins for each host: at least 1').max(1000),
  home_sale_fee: percent('Fee on things sent by their owner'),
  home_minimum_price: dollars('Lowest price from home').refine(
    (c) => c >= 100,
    'Lowest price from home: at least $1',
  ),
  home_ship_days: z.coerce.number().int().min(1, 'Days to send it: at least 1').max(30),
  home_arrive_days: z.coerce.number().int().min(1, 'Days to report: at least 1').max(60),
  host_notice_renter_days: noticeDays,
  host_notice_host_days: noticeDays,
  host_check_days: z.coerce.number().int().min(1, 'Days between checks: at least 1').max(365),
  host_check_hours: z.coerce.number().int().min(1, 'Hours for a check: at least 1').max(168),
  host_check_bins: z.coerce.number().int().min(1, 'Bins in a check: at least 1').max(20),
  host_claim_days: z.coerce.number().int().min(1, 'Days to report: at least 1').max(365),
  host_share: percent('Our share of the rent').refine((b) => b <= 5000, 'Our share: at most 50%'),
  suggestions_per_day: z.coerce
    .number()
    .int()
    .min(1, 'Suggestions a day: at least 1')
    .max(10000, 'Suggestions a day: at most 10000'),
  storage_tax: percent('Tax on storage'),
  sales_tax: percent('Tax on sales'),
  retry_days: z.string().transform((v, ctx) => {
    const days = v
      .split(/[,\s]+/)
      .filter(Boolean)
      .map(Number);
    if (days.some((d) => !Number.isInteger(d) || d < 1 || d > 60) || days.length > 10) {
      ctx.addIssue({
        code: 'custom',
        message: 'Retries: whole days between 1 and 60, separated by commas',
      });
      return z.NEVER;
    }
    return days;
  }),
});

export async function saveSettings(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const { supabase, role } = await requireTeam();
  if (role !== 'admin') return { ok: false, message: 'Only admins change settings.' };
  const parsed = formSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the fields.' };
  const f = parsed.data;
  try {
    await updateSettings(supabase, {
      bin_price_cents: f.bin_price,
      oversized_price_cents: f.oversized_price,
      shelf_price_cents: f.shelf_price,
      intake_fee_cents: f.intake_fee,
      bin_intake_fee_cents: f.bin_intake_fee,
      commission_rate_bps: f.commission,
      payout_minimum_cents: f.payout_minimum,
      return_window_days: f.return_window_days,
      prorate_rentals: form.get('prorate_rentals') === 'on',
      ebay_enabled: form.get('ebay_enabled') === 'on',
      facebook_enabled: form.get('facebook_enabled') === 'on',
      storage_tax_rate_bps: f.storage_tax,
      sales_tax_rate_bps: f.sales_tax,
      payment_retry_days: f.retry_days,
      minimum_price_cents: f.minimum_price,
      home_plan_price_cents: f.home_plan_price,
      free_rooms: f.free_rooms,
      free_things: f.free_things,
      storage_open: form.get('storage_open') === 'on',
      selling_open: form.get('selling_open') === 'on',
      hosts_open: form.get('hosts_open') === 'on',
      host_max_bins: f.host_max_bins,
      home_sales_open: form.get('home_sales_open') === 'on',
      home_sale_fee_bps: f.home_sale_fee,
      home_minimum_price_cents: f.home_minimum_price,
      home_ship_days: f.home_ship_days,
      home_arrive_days: f.home_arrive_days,
      host_booking_open: form.get('host_booking_open') === 'on',
      host_notice_renter_days: f.host_notice_renter_days,
      host_notice_host_days: f.host_notice_host_days,
      host_share_bps: f.host_share,
      host_check_days: f.host_check_days,
      host_check_hours: f.host_check_hours,
      host_check_bins: f.host_check_bins,
      host_claim_days: f.host_claim_days,
      privacy_email: f.privacy_email,
      card_required: form.get('card_required') === 'on',
      photo_suggestions: form.get('photo_suggestions') === 'on',
      ai_suggestions_per_day: f.suggestions_per_day,
      pickup_photo_lists: form.get('pickup_photo_lists') === 'on',
      second_step_required: form.get('second_step_required') === 'on',
    });
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath('/admin/settings');
  return { ok: true, message: 'Saved. New prices apply from the next statement.' };
}
