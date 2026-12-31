# STOR.IST app build plan

Dec 20, 2026 · @Rik Logtenberg

This plan builds the STOR.IST pilot in nine phases: a shared Supabase backend, a staff intake app, a customer app, a back-office dashboard and a storefront. It is written to hand to Claude Code; each phase ends in checks that must pass before the next begins.

## Scope

The pilot serves 10–15 households in Nelson, BC, from one sublet unit. The business rules are in the [pilot plan](https://claude.ai/artifact/4E4KR9qTpEAmxT3AjTEedq), and the customer app follows the [customer mockup](https://claude.ai/artifact/4Nh2mRPwMypgABCu2Xc635).

**In the pilot build**

- Staff intake app: scan, photo, size category, scan into bin, bin onto shelf, in under a minute per item
- Driver pickup flow inside the staff app: label, scan and verification photo at the door
- Customer app: see items, add details, move items between Stored, For sale and Coming home, book pickups and collection windows, see the bill and credit
- Back-office dashboard: customers, inventory, locations, label printing, pick lists, orders, billing, payouts
- Storefront: public listings with Stripe checkout and local pickup
- Billing at $15 per bin, $15 per thing straight on a shelf, $30 per oversized spot, $3 intake per item, 30% commission; credit against the bill; payouts above a minimum
- Cross-listing to eBay and Facebook Marketplace, with one inventory record as the source of truth

**Left out of the pilot**

- Delivery to customers, RFID, multi-currency, a native buyer app
- Automated lien and unpaid-account handling
- Route planning for drivers; pickups run on one set day

## Architecture and repo layout

One TypeScript monorepo holds two mobile apps, one web app and the Supabase project, so every surface shares the same types and business rules. Use pnpm workspaces with Turborepo, and the latest stable version of each framework at the time of the build.

| Path | What it is | Stack |
| --- | --- | --- |
| `apps/customer` | Customer app (iOS, Android) | Expo, Expo Router |
| `apps/staff` | Staff app: intake, driver pickup, picking | Expo, Expo Router, camera barcode scanning |
| `apps/web` | Back-office dashboard at `/admin`, public storefront at `/` | Next.js App Router, hosted on Vercel |
| `packages/core` | Shared types, status rules, pricing maths, zod schemas | TypeScript, no framework code |
| `packages/api` | Typed Supabase client and query functions used by all apps | supabase-js, generated types |
| `packages/ui` | Design tokens from the mockup (green and ink, Space Grotesk and Inter) | TypeScript |
| `supabase/` | Migrations, RLS policies, seed data, edge functions | Postgres, Deno edge functions |

Rules that shape the code:

- **Postgres owns the truth.** Status changes, scans, billing and listing sync run in database functions or edge functions, never in app code alone. Apps call one RPC per action, such as `scan_item_into_bin`.
- **Every custody change writes a scan event** in the same transaction as the change.
- **Photos** go to Supabase Storage in a private bucket; the storefront reads listing photos through a public bucket that holds only for-sale images.
- **Secrets** for Stripe and eBay live only in edge function secrets, never in an app bundle.
- **Three environments:** local (Supabase CLI), staging and production, each its own Supabase project and Stripe mode.

## Data model

Every item is its own row that belongs to a customer and points at a location, and locations form one tree. All tables use UUID keys, `created_at` and `updated_at`; money is stored as integer cents in CAD.

| Table | Holds | Key fields |
| --- | --- | --- |
| `profiles` | One row per signed-in person | `role` (customer, staff, driver, admin), name, phone, `stripe_customer_id`, `stripe_connect_account_id` |
| `locations` | The location tree | `parent_id`, `kind` (region, site, floor, locker, shelf, bin, spot), `name`, `zone` (front pick shelf or back) |
| `labels` | Every printed QR label | `code` (short random string), `target_type` (bin, item, bag), `target_id`, `assigned_at` |
| `rentals` | What a customer is billed for | `customer_id`, `location_id`, `kind` (bin, oversized), `started_at`, `ended_at` |
| `items` | Every stored thing | `owner_id`, `location_id`, `label_id` (null while it shares a bin label), `status`, `size_category`, `title`, `description`, `floor_price`, `list_price` |
| `item_photos` | Photos per item | `item_id`, `storage_path`, `kind` (customer pre-photo, door verification, intake, listing) |
| `scan_events` | Append-only custody trail | `item_id`, `label_id`, `actor_id`, `action`, `from_location_id`, `to_location_id`, `photo_id`, `occurred_at` |
| `pickups` and `pickup_items` | Booked pickups and the items on each | `customer_id`, `pickup_date`, `address`, `status`, `driver_id` |
| `collection_windows` and `collection_bookings` | Set windows at the unit and who has booked | `site_id`, `starts_at`, `ends_at`, `capacity`; `customer_id` or `order_id`, item list |
| `listings` | One row per item per channel | `item_id`, `channel` (storefront, ebay, facebook), `external_id`, `url`, `status`, `last_synced_at` |
| `orders` | A sale on any channel | `item_id`, `channel`, `sale_price`, `channel_fees`, `buyer_contact`, `status`, `return_window_ends_at` |
| `ledger_entries` | Every charge and credit per customer | `customer_id`, `type` (storage, intake, sale\_credit, commission, payment, payout, adjustment), `amount`, `ref_table`, `ref_id`, `available_at` |
| `statements` | The monthly bill | `customer_id`, `period`, `total_charges`, `credit_applied`, `amount_due`, `stripe_payment_intent_id`, `status` |
| `payouts` | Payout requests | `customer_id`, `amount`, `stripe_transfer_id`, `status` |
| `settings` | Prices and rules, editable in the dashboard | bin price, oversized price, intake fee, commission rate, payout minimum, return window days |

Notes for the build:

- A bin is a `locations` row of kind `bin` with a label. An oversized item occupies a `spot`. An item about as big as a bin can stand on a `shelf` by itself, and then has its own rental (`rentals.item_id`). A customer’s bill is the sum of their open `rentals`.
- A customer’s balance is always the sum of their `ledger_entries`; never store a running balance.
- Labels are printed in batches before they are used. A label is bound to its bin, item or bag the first time it is scanned.
- A label’s QR code encodes a URL of the form `https://<domain>/l/<code>`, so any phone camera opens a useful page and the staff app reads the same code.

## Item statuses and scan rules

An item has exactly one status, and only the transitions below are allowed. Enforce them in one database function, `transition_item`, which every RPC calls.

| From | To | Triggered by | Shown to customer as |
| --- | --- | --- | --- |
| (new) | `expected` | Customer pre-photos the item when booking a pickup | Awaiting pickup |
| `expected` or (new) | `in_transit` | Driver labels, scans and photographs it at the door | In transit |
| `in_transit` | `expected` | Driver takes it back out of its bin or off its label at the door (added after the first real pickup, see decisions.md) | Awaiting pickup |
| `in_transit` or (new) | `stored` | Staff scan it into a bin and the bin onto a shelf | Stored |
| `stored` | `for_sale` | Customer sets a floor price and taps Sell | For sale |
| `for_sale` | `stored` | Customer withdraws it; all listings are pulled | Stored |
| `for_sale` | `sold` | A paid order on any channel; all other listings are pulled | Sold |
| `stored` | `handed_over` | Its owner sold a thing at home themselves, on another site (see decisions.md) | Sold |
| `sold` | `handed_over` | Staff scan it out to the buyer at the unit | Sold |
| `sold` | `for_sale` | Buyer cancels or returns it inside the return window | For sale |
| `handed_over` | `stored` | Buyer brings it back after collection, inside the return window; staff take it back in (added in Phase 8 review, see decisions.md; or the owner's own sale fell through) | Stored |
| `stored` or `for_sale` | `return_requested` | Customer taps Bring home and books a collection window | Coming home |
| `return_requested` | `stored` | Customer keeps it after all, before staff pull it (added after the UI review, see decisions.md) | Stored |
| `return_requested` | `ready` | Staff pull it on a retrieval day and scan it to the collection shelf | Ready to collect |
| `ready` | `returned` | Staff scan it out to the customer | Returned |
| `ready` | `stored` | A delivery that could not be handed over goes back | Stored |
| `stored`, `return_requested` | `returned` | Staff take it out of its bin for good: it went home there and then, or it was listed by mistake (then it is also hidden) | Returned |

Scan rules:

- Scanning a bin label, then item after item, puts each item in that bin. Scanning a bin, then a shelf, moves the bin and everything in it.
- A small item shares its bin’s label. When it leaves the bin alone, the staff app prompts for a new item label and binds it.
- Moving a `for_sale` item to the front pick shelf is a location change only; its status stays the same.
- A sale must lock the item row and pull other listings in the same transaction or job, so one item can never sell twice.

## Access rules

Row Level Security is on for every table, with policies written and tested in the same migration as the table.

| Role | Can read | Can change |
| --- | --- | --- |
| Customer | Own profile, items, photos, rentals, pickups, bookings, ledger, statements, payouts | Item details and prices, sell or bring-home requests, bookings, payout requests; all through RPCs |
| Driver | Pickups assigned to them and the items on those pickups | Door scans and verification photos |
| Staff | All operational data for their site | Scans, locations, intake, picking, handovers |
| Admin | Everything | Settings, prices, refunds, adjustments, payouts, staff accounts |
| Public (storefront) | A database view of active listings: title, description, price, listing photos | Nothing; checkout runs through an edge function |

Customers sign in with an email one-time code. Staff, drivers and admins are invited from the dashboard. The storefront never exposes the owner of an item or its location.

## Build phases

Build in this order, one phase per branch and pull request. A phase is done only when its checks pass on staging. Phases 1 to 3 are enough to start taking in pilot households’ items.

### Phase 0: Foundation

- Monorepo scaffold, linting, formatting, type checking, CI on every pull request
- Supabase project wired for local, staging and production; generated types in `packages/api`
- Auth with roles; seed script that creates one region, one site, lockers, shelves, 40 bins and test users
- Empty shells of all three apps that sign in and show the user’s role

**Checks:** a fresh clone runs with one command; CI is green; a customer cannot read another customer’s profile (RLS test).

### Phase 1: Inventory core and labels

- Migrations for `locations`, `labels`, `rentals`, `items`, `item_photos`, `scan_events`, `settings`, with RLS
- `transition_item` and the scan RPCs: bind label, scan item into bin, move bin to shelf, move item
- Dashboard: location tree editor, label batch generator that outputs a printable PDF of QR labels, inventory table with search, item detail with scan history

**Checks:** database tests cover every allowed and blocked transition; moving a bin moves its items; every change writes a scan event; a printed label scans correctly from a phone.

### Phase 2: Staff intake app

- Intake loop on one screen: scan bin, then for each item take a photo, pick a size category, confirm; then scan the shelf
- Pick or create the customer at the start of a session; open a rental the first time a bin is used for them
- Photos upload in the background with retry; a queue holds scans while the signal drops and syncs when it returns
- Lookup: scan any label to see what and where it is

**Checks:** 20 items go from door to shelf in under 20 minutes on a real phone; airplane-mode scans sync without duplicates; intake fees post to the ledger once per item.

### Phase 3: Customer app

- Gallery of items grouped as Stored, For sale, Coming home and Sold, matching the mockup
- Item detail: add title, description and photos; set a floor price and list price; Sell, Withdraw, Bring home
- Bill card: this month’s charges, credit from sales, amount due
- Push notifications for item arrived, item sold, ready to collect, statement issued

**Checks:** a customer sees only their own items; each action changes the status as the table above allows; the app is usable with one hand and passes an accessibility pass for contrast and touch target size.

### Phase 4: Pickups and collection

- Customer books a pickup on the set pickup day and pre-photos items, creating `expected` items
- Driver view in the staff app: today’s stops, and at each door label, scan and verification photo per item, then customer sign-off on the count
- Collection windows: admin sets them; customers and buyers book a slot; staff get a pick list grouped by locker and shelf for each retrieval day
- Handover scan at the unit closes the item out

**Checks:** an item stays `in_transit` until scanned into a bin; the pick list matches booked items exactly; an unbooked handover is blocked.

### Phase 5: Billing, credit and payouts

- Card on file, monthly statements, ledger, credit applied before the card is charged, payout requests (details in the next section)
- Dashboard: statements, failed payments, adjustments, payout approvals

**Checks:** statement totals match a hand calculation for five seeded customers, including a mid-month bin and a sale; a webhook delivered twice changes nothing the second time; credit cannot be paid out before its return window ends.

### Phase 6: Storefront

- Public listing grid, item page, Stripe Checkout, booking of a pickup slot after payment
- Sold items disappear at once; order emails to buyer and owner
- Basic SEO: server-rendered pages, structured product data, sitemap

**Checks:** two buyers paying for the same item at the same moment produce one order and one automatic refund; the owner’s credit appears with the right commission.

### Phase 7: Cross-listing

- Listing sync jobs per channel (details below), listing status in the dashboard, pull-everywhere on sale or withdrawal

**Checks:** a storefront sale ends the eBay listing within one minute; an eBay sale marks the item sold and pulls the storefront listing; every sync failure shows in the dashboard with a retry button.

### Phase 8: Pilot hardening

- Error tracking in Sentry for all apps and edge functions; database backups verified by a test restore
- App store builds through EAS for TestFlight and Android internal testing
- A short staff guide and a customer onboarding flow; a feedback button in the customer app

**Checks:** a full dry run with one real household from pickup to sale to payout, with no manual database edits.

## Billing, credit and payouts

The ledger in Postgres decides what each customer owes; Stripe only moves the money. This keeps credit, commission and payouts in one place across all sales channels.

**Charges**

- Intake: $3 per item, posted when the item first reaches `stored`. A per-customer flag waives it for pilot households.
- Storage: $15 per bin, $15 per thing straight on a shelf and $30 per oversized spot per month, from open `rentals`. Whether part months are prorated is an open decision below.
- Prices come from `settings`, never from constants in code.

**Sales**

- When an order is paid, post a `sale_credit` for the sale price and a `commission` debit of 30%. Channel fees, such as eBay’s, are recorded on the order; who absorbs them is an open decision.
- The credit’s `available_at` is the end of the buyer return window. It offsets the bill straight away but cannot be paid out until then.

**Monthly statement**

1. A scheduled job on the first of the month totals each customer’s charges for the period.
2. Credit is applied first. Any remainder is charged to the card on file with an off-session payment.
3. Failed payments retry on a schedule, notify the customer and show in the dashboard.

**Payouts**

- A customer with available credit above the minimum ($25) can request a payout in the app.
- First request sends them through Stripe-hosted Connect onboarding to add a bank account. Use Stripe’s currently recommended Connect setup for a platform that collects payments and pays out sellers; check Stripe’s docs at build time.
- An admin approves the payout in the dashboard during the pilot; approval creates the transfer and a `payout` ledger entry.

**Webhooks:** one edge function receives Stripe events, verifies the signature, stores each event id and ignores repeats.

## Cross-listing

eBay can be fully automated; Facebook Marketplace cannot, so it gets a staff-assisted flow. Both sit behind one channel interface in `packages/core` with `publish`, `update`, `end` and `handleSale`, so a new channel is a new adapter.

**eBay (automated)**

- Use eBay’s Sell APIs with one STOR.IST seller account. Per eBay’s [publishing guide](https://developer.ebay.com/api-docs/sell/static/inventory/publishing-offers.html), the account must opt in to business policies and have fulfillment, return and payment policies; then the flow is create an inventory location, create the inventory item, create an offer and publish it.
- The item’s UUID is the eBay SKU. Store the offer and listing ids on the `listings` row.
- Receive order notifications, with a polling job every few minutes as a backstop. An eBay order runs the same sale path as a storefront order.
- Start in eBay’s sandbox. Local pickup listings have extra requirements; confirm them before choosing pickup-only or shipping.

**Facebook Marketplace (staff-assisted)**

- Meta’s listing APIs are a [partnership program](https://developers.facebook.com/docs/marketplace/partnerships/) for eligible third-party partners, not open to any developer. Meta’s [Seller app](https://about.fb.com/news/2026/07/introducing-seller-app-facebook-marketplace/), launched July 2026 for US users, has bulk listing inside the app but no third-party API.
- The dashboard shows a queue of items to list, each with copy buttons for title, price and description and a photo download. Staff post by hand, then paste the listing URL back.
- When an item sells or is withdrawn elsewhere, the dashboard raises a “take down on Facebook” task and notifies staff by push. A Facebook sale is recorded by staff as a manual order, paid at handover.
- Do not automate Facebook with a headless browser; it breaks Meta’s terms and risks the account.

**Storefront:** the storefront reads straight from inventory, so it needs no sync.

## Engineering conventions

- TypeScript in strict mode everywhere; zod schemas at every boundary; no `any`.
- Every schema change is a migration file in `supabase/migrations`; never edit the database by hand. Regenerate types after each migration.
- Business rules live in Postgres functions or `packages/core`, with tests. Screens stay thin.
- Tests: pgTAP or equivalent for transitions, RLS and ledger maths; unit tests for `packages/core`; one end-to-end happy path per app (Maestro for mobile, Playwright for web).
- Edge functions are idempotent and safe to retry. Scheduled jobs use Supabase cron.
- Staff app design: large touch targets, one action per screen, sound and haptic feedback on every scan, works with gloves and poor signal.
- Customer app design: follow the mockup’s tokens; plain language; no jargon such as “SKU” or “ledger”.
- Keep a `CLAUDE.md` at the repo root with commands, conventions and the current phase, and a `docs/decisions.md` log of choices made during the build.
- Small pull requests, one concern each, with the phase checks listed in the description.

## Open decisions

Each has a default so the build is never blocked; all are settings or small changes if the answer differs.

| Decision | Default used in the build | Needed by |
| --- | --- | --- |
| Buyer return window | 14 days | Phase 5 |
| Prorate the first and last month of a rental | Yes, by day | Phase 5 |
| Who absorbs eBay and card fees on a sale | STOR.IST, out of its 30% | Phase 5 |
| GST and PST on storage fees and on sales | Tax fields built in, rates set to 0 until an accountant confirms | Phase 5 |
| Do buyers get shipping, or local pickup only | Local pickup only | Phase 6 |
| Does a customer approve each sale, or is the floor price enough | Floor price is enough; sales at or above it go through | Phase 6 |
| Can STOR.IST edit a customer’s title, description and price | Yes for title and description, never below the floor price | Phase 3 |
| App name, domain and Apple and Google developer accounts | STOR.IST (working name until December 2026: Storage.ai); accounts in Rik’s name | Phase 0 for the domain, Phase 8 for stores |
| Label printer and label size | 2 inch square thermal labels, PDF sheets as fallback | Phase 1 |
| Mobile signal at the unit | Assume poor; offline queue in the staff app | Phase 2 |

## Kickoff prompt for Claude Code

Export this doc as Markdown, save it in an empty repo as `docs/build-plan.md`, then paste the prompt below. Start a new session for each later phase with “Read CLAUDE.md and docs/build-plan.md, then build the next phase.”

```text
You are building STOR.IST, a storage and resale service piloting in Nelson, BC.
The full plan is in docs/build-plan.md. Read all of it before writing code.

Rules:
1. Build one phase at a time, in order, starting with Phase 0. Stop at the end of
   each phase, show me the result of every check listed for that phase, and wait
   for my go-ahead before the next one.
2. Follow the architecture, data model, status transitions and access rules in the
   plan exactly. If something in the plan is wrong or unclear, stop and ask; do
   not quietly change it. Record every decision in docs/decisions.md.
3. Use the defaults in "Open decisions" and keep each one a setting, not a constant.
4. Use the latest stable versions of Expo, Next.js, supabase-js and the Stripe SDK,
   and check their current docs rather than relying on memory.
5. Develop against a local Supabase stack. Never touch a production project, live
   Stripe keys or a real eBay account without asking me first.
6. Write tests alongside the code. A phase is not done until its checks pass.
7. Create CLAUDE.md in Phase 0 with the commands, conventions and current phase,
   and keep it up to date.

Begin with Phase 0. First tell me what accounts, keys or tools you need from me.
```
