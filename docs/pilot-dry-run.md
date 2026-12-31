# Pilot dry run: one real household, pickup to payout

The Phase 8 check: one real household goes from pickup to sale to payout, on staging, with no manual database edits. Tick each line and note the time and anything odd. Any step that needed a workaround is a bug to file before the pilot.

Use **staging** (its own Supabase project, Stripe in test mode, eBay sandbox). Do not use production for the dry run.

## Before the day

- [ ] Staging Supabase project migrated from `main` (`supabase db push` against staging, run by you), edge functions deployed, secrets set: Stripe test keys and webhook secret, `EMAIL_API_URL`/`RESEND_API_KEY`, `PUBLIC_SUPABASE_URL`, `SENTRY_DSN`, the eBay sandbox secrets.
- [ ] Vault secrets `project_url` and `service_key` set, so the cron jobs run (statements, charges, emails, listing sync).
- [ ] Back office on the staging domain; `NEXT_PUBLIC_SENTRY_DSN` set; a test error shows up in Sentry.
- [ ] Preview builds of both apps installed from EAS (`eas build --profile preview`) on the driver's and the household's phones.
- [ ] `pnpm db:restore-check <staging-dump>` passes on a dump from the staging project's latest backup.
- [ ] 20 labels printed; a bin and a locker labelled; collection times open for the week.
- [ ] Settings checked: prices, commission, return window, payout minimum, pickup days; `ebay_enabled` on for the sandbox.

## The run

1. [ ] The household signs up in the customer app, sees the welcome once, adds a card (Stripe test card), books a pickup and lists 5 things with photos.
2. [ ] The driver opens **Today's pickups**, labels and scans each thing at the door, takes the photos; the household signs off on the count. Try one scan with flight mode on; it syncs later.
3. [ ] At the unit: **Receive a pickup**, then intake into a bin, bin into a locker. The household sees every thing as stored, with its photo.
4. [ ] The household puts 2 things up for sale with prices. Staff check both in **Back office → Ready to list** and put them in the shop. Both appear there at once, on eBay sandbox within a minute or two, and in the **Post on Facebook** queue.
5. [ ] A buyer (someone else, test card) buys thing 1 in the shop. It disappears from the shop at once; the eBay listing ends within a minute; a **Take down on Facebook** task and a push arrive. Buyer and owner get emails.
6. [ ] The buyer books a collection time from their email link; staff pick it (**Pick list**) and **Hand over**.
7. [ ] Thing 2 sells as a Facebook sale: **Record Facebook sale**, agree a time with the buyer, **Orders → Book a collection time**, then handover with payment.
8. [ ] The household asks for 1 thing back: books a collection time, staff pick and hand it over.
9. [ ] The household sends feedback from the app; it shows in **Back office → Feedback**.
10. [ ] Statement: a bill covers a whole month and can only be made once that month has ended, so start the dry run in the last days of a month and do this step on the 1st (the scheduled job makes them; **Billing → Make statements** does the same). The bill shows the bin, the floor spot, intake and the sale credit; credit is used before the card; the card charge succeeds.
11. [ ] After the return window (set it to 1 day in Settings before anyone buys; it starts at handover): the household requests a payout; an admin approves it; the Stripe test transfer appears.

The same journey runs automatically on the local stack in `packages/api/integration/pilot-dry-run.int.test.ts`. Run it first; this list is for the real people, phones and accounts that it stands in for.

## Afterwards

- [ ] Every step above done in the apps or back office, none in the database.
- [ ] Sentry: no unexplained errors.
- [ ] The scan history of each thing (Back office → Inventory → the thing) reads as a complete story.
- [ ] Notes and timings written up; bugs filed.
