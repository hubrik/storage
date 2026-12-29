'use client';
import type { Settings } from '@storage/api';
import { useActionState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { saveSettings } from './actions';

const input = 'min-h-10 w-32 rounded-lg border border-line-strong bg-white px-2 text-sm';
const dollars = (cents: number) => (cents / 100).toFixed(2);
const percent = (bps: number) => String(bps / 100);

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      {children}
      {hint && <span className="font-normal text-muted">{hint}</span>}
    </label>
  );
}

export function SettingsForm({ settings: s, editable }: { settings: Settings; editable: boolean }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(saveSettings, null);
  return (
    <form action={action} className="flex flex-col gap-6">
      <fieldset
        disabled={!editable}
        className="grid gap-4 rounded-xl border border-line bg-white p-4 sm:grid-cols-3"
      >
        <legend className="px-1 font-display text-lg font-bold">Prices</legend>
        <Field label="Bin, per month ($)">
          <input
            name="bin_price"
            defaultValue={dollars(s.bin_price_cents)}
            inputMode="decimal"
            className={input}
          />
        </Field>
        <Field label="Oversized spot, per month ($)">
          <input
            name="oversized_price"
            defaultValue={dollars(s.oversized_price_cents)}
            inputMode="decimal"
            className={input}
          />
        </Field>
        <Field
          label="Thing on a shelf, per month ($)"
          hint="For each thing that stands on a shelf by itself. The front pick shelf is free."
        >
          <input
            name="shelf_price"
            defaultValue={dollars(s.shelf_price_cents)}
            inputMode="decimal"
            className={input}
          />
        </Field>
        <Field label="Intake, per item ($)">
          <input
            name="intake_fee"
            defaultValue={dollars(s.intake_fee_cents)}
            inputMode="decimal"
            className={input}
          />
        </Field>
        <Field
          label="Intake, per bin packed at a pickup ($)"
          hint="Once per bin, instead of the fee for each thing in it."
        >
          <input
            name="bin_intake_fee"
            defaultValue={dollars(s.bin_intake_fee_cents)}
            inputMode="decimal"
            className={input}
          />
        </Field>
        <label className="flex items-center gap-2 text-sm font-semibold sm:col-span-3">
          <input
            type="checkbox"
            name="prorate_rentals"
            defaultChecked={s.prorate_rentals}
            className="size-5"
          />
          Charge part months by the day
        </label>
      </fieldset>
      <fieldset
        disabled={!editable}
        className="grid gap-4 rounded-xl border border-line bg-white p-4 sm:grid-cols-3"
      >
        <legend className="px-1 font-display text-lg font-bold">Organizing at home</legend>
        <Field
          label="Unlimited plan, per month ($)"
          hint="On the website. Those who pay already keep the price they started with. In the iPhone app Apple sets it: change it in App Store Connect too."
        >
          <input
            name="home_plan_price"
            defaultValue={dollars(s.home_plan_price_cents)}
            inputMode="decimal"
            className={input}
          />
        </Field>
        <Field label="Free rooms">
          <input
            name="free_rooms"
            defaultValue={s.free_rooms}
            inputMode="numeric"
            className={input}
          />
        </Field>
        <Field
          label="Free things"
          hint="Lowering this takes nothing away. People over it cannot add more."
        >
          <input
            name="free_things"
            defaultValue={s.free_things}
            inputMode="numeric"
            className={input}
          />
        </Field>
      </fieldset>
      <fieldset
        disabled={!editable}
        className="grid gap-4 rounded-xl border border-line bg-white p-4 sm:grid-cols-3"
      >
        <legend className="px-1 font-display text-lg font-bold">Selling elsewhere</legend>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input
            type="checkbox"
            name="ebay_enabled"
            defaultChecked={s.ebay_enabled}
            className="size-5"
          />
          List things for sale on eBay
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input
            type="checkbox"
            name="facebook_enabled"
            defaultChecked={s.facebook_enabled}
            className="size-5"
          />
          Queue things for staff to post on Facebook
        </label>
      </fieldset>
      <fieldset
        disabled={!editable}
        className="grid gap-4 rounded-xl border border-line bg-white p-4 sm:grid-cols-3"
      >
        <legend className="px-1 font-display text-lg font-bold">Sales and payouts</legend>
        <Field label="Commission (%)">
          <input
            name="commission"
            defaultValue={percent(s.commission_rate_bps)}
            inputMode="decimal"
            className={input}
          />
        </Field>
        <Field
          label="Buyer return window (days)"
          hint="Starts when the buyer collects. Sale credit can be paid out after it."
        >
          <input
            name="return_window_days"
            type="number"
            min={0}
            max={365}
            defaultValue={s.return_window_days}
            className={input}
          />
        </Field>
        <Field label="Payout minimum ($)">
          <input
            name="payout_minimum"
            defaultValue={dollars(s.payout_minimum_cents)}
            inputMode="decimal"
            className={input}
          />
        </Field>
        <Field
          label="Lowest price for a thing ($)"
          hint="Customers cannot sell for less. Things already for sale keep their price."
        >
          <input
            name="minimum_price"
            defaultValue={dollars(s.minimum_price_cents)}
            inputMode="decimal"
            className={input}
          />
        </Field>
      </fieldset>
      <fieldset
        disabled={!editable}
        className="grid gap-4 rounded-xl border border-line bg-white p-4 sm:grid-cols-3"
      >
        <legend className="px-1 font-display text-lg font-bold">Tax and card payments</legend>
        <Field label="Tax on storage (%)" hint="0 until an accountant confirms.">
          <input
            name="storage_tax"
            defaultValue={percent(s.storage_tax_rate_bps)}
            inputMode="decimal"
            className={input}
          />
        </Field>
        <Field label="Tax on sales (%)" hint="Saved, but not charged on sales yet.">
          <input
            name="sales_tax"
            defaultValue={percent(s.sales_tax_rate_bps)}
            inputMode="decimal"
            className={input}
          />
        </Field>
        <Field label="Retry a failed card after (days)" hint="One number per retry, e.g. 3, 5, 7.">
          <input
            name="retry_days"
            defaultValue={s.payment_retry_days.join(', ')}
            className={input}
          />
        </Field>
        <label className="flex items-center gap-2 text-sm font-semibold sm:col-span-3">
          <input
            type="checkbox"
            name="card_required"
            defaultChecked={s.card_required}
            className="size-5"
          />
          Customers save a card before booking a pickup
        </label>
        <label className="flex items-start gap-2 text-sm font-semibold sm:col-span-3">
          <input
            type="checkbox"
            name="photo_suggestions"
            defaultChecked={s.photo_suggestions}
            className="size-5"
          />
          <span>
            Suggest a name, notes and price from photos
            <span className="block font-normal text-muted">
              Sends the photos to Anthropic when a customer asks, for a few cents each time. Add the
              ANTHROPIC_API_KEY secret in Supabase first, and check that your privacy policy says
              so.
            </span>
          </span>
        </label>
        <div className="sm:col-span-3">
          <Field
            label="Suggestions a day for each person"
            hint="Lift it for one customer on their page, under Customers."
          >
            <input
              name="suggestions_per_day"
              defaultValue={s.ai_suggestions_per_day}
              inputMode="numeric"
              className={input}
            />
          </Field>
        </div>
        <label className="flex items-start gap-2 text-sm font-semibold sm:col-span-3">
          <input
            type="checkbox"
            name="pickup_photo_lists"
            defaultChecked={s.pickup_photo_lists}
            className="size-5"
          />
          <span>
            List and price things from photos
            <span className="block font-normal text-muted">
              Sends the driver&apos;s photo to Anthropic, for a few cents each time. It can show the
              inside of a customer&apos;s home. Also sends the names of new things, to estimate what
              they are worth and to sort them into categories, and a photo of a thing when its name
              is not enough to sort it. Needs the same ANTHROPIC_API_KEY secret, and your privacy
              policy has to say so. When this is off, drivers type the list and new things get no
              estimate or category.
            </span>
          </span>
        </label>
        <Field
          label="Email for privacy questions"
          hint="Shown on the privacy policy. The law asks for someone to write to."
        >
          <input
            name="privacy_email"
            type="email"
            defaultValue={s.privacy_email ?? ''}
            className={`${input} w-64`}
          />
        </Field>
      </fieldset>
      <fieldset
        disabled={!editable}
        className="grid gap-4 rounded-xl border border-line bg-white p-4 sm:grid-cols-2"
      >
        <legend className="px-1 font-display text-lg font-bold">Who sells the plan</legend>
        <p className="text-sm text-muted sm:col-span-2">
          Shown to everyone on the order for the Unlimited plan, and in the copy that we email. BC
          law asks for the full legal name.
        </p>
        <Field label="Legal name" hint="As registered, with Ltd. or Inc.">
          <input
            name="business_name"
            type="text"
            maxLength={200}
            defaultValue={s.business_name ?? ''}
            className={`${input} w-64`}
          />
        </Field>
        <Field label="Business address" hint="Where letters reach you.">
          <input
            name="business_address"
            type="text"
            maxLength={300}
            defaultValue={s.business_address ?? ''}
            className={`${input} w-64`}
          />
        </Field>
        <Field label="Email for help" hint="For support, billing and cancelling.">
          <input
            name="support_email"
            type="email"
            maxLength={200}
            defaultValue={s.support_email ?? ''}
            className={`${input} w-64`}
          />
        </Field>
        <Field label="Phone" hint="For the same questions.">
          <input
            name="support_phone"
            type="tel"
            maxLength={40}
            defaultValue={s.support_phone ?? ''}
            className={`${input} w-64`}
          />
        </Field>
      </fieldset>
      <fieldset
        disabled={!editable}
        className="grid gap-4 rounded-xl border border-line bg-white p-4"
      >
        <legend className="px-1 font-display text-lg font-bold">Signing in</legend>
        <label className="flex items-start gap-2 text-sm font-semibold">
          <input
            type="checkbox"
            name="second_step_required"
            defaultChecked={s.second_step_required}
            className="size-5"
          />
          <span>
            Everyone on the team uses a second sign-in step
            <span className="block font-normal text-muted">
              Staff, drivers and admins type a code from an app on their phone after the emailed
              one. Set up your own first, under your name in the menu. Anyone who has not is asked
              to the next time they open the back office or the staff app.
            </span>
          </span>
        </label>
      </fieldset>
      {editable && (
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="min-h-10 rounded-lg bg-ink px-4 text-sm font-semibold text-white disabled:opacity-60"
          >
            Save settings
          </button>
          <FormMessage state={state} />
        </div>
      )}
    </form>
  );
}
