# Decisions

A log of choices made during the build. Newest at the bottom of each phase.

## Phase 0: Foundation

- **TypeScript 6.0, not 7.** TypeScript 7.1 (the native compiler) is `latest` on npm, but Expo SDK 58's template pins `~6.0.3` and the lint toolchain uses the TypeScript JS API. The whole repo uses `~6.0.3` so the apps and packages agree. Revisit when Expo moves to 7.
- **One React version.** Expo SDK 58 pins React 19.3.0; Next 16.5 accepts any React 19. The web app and a root `pnpm.overrides` pin React and React DOM to 19.3.0 so only one copy is installed.
- **pnpm `node-linker=hoisted`.** Expo supports isolated installs since SDK 54, but hoisted is its documented fallback and avoids Metro and native module resolution problems. Revisit if it causes phantom dependency issues.
- **ESLint.** The web app and the packages use ESLint 10. The Expo apps use ESLint 9, because `eslint-config-expo` 58 bundles an `eslint-plugin-react` that fails on ESLint 10.
- **Local Supabase ports 553xx.** Another local Supabase project on this machine already uses the default 543xx ports, so this project uses 55321 (API), 55322 (DB), 55323 (Studio) and 55324 (Mailpit).
- **`locations` is created in Phase 0**, not Phase 1, because the Phase 0 seed has to create the region, site, lockers, shelves and 40 bins. Phase 1 adds the rest of the inventory tables.
- **Role helpers live in a `private` schema** (`private.user_role()`, `is_staff()`, `is_admin()`, `is_driver()`) that the API does not expose. They are `security definer` so policies on `profiles` do not recurse.
- **Roles change only through `set_user_role`** (admins only). Column privileges let people edit only `full_name` and `phone` on their own profile. Invited team members get their role from `app_metadata`, which only the service role can set.
- **"Staff see their site."** Staff and admins see every site's operational data. Site scoping can be added with a `site_id` on profiles.
- **Sign-in.** Customers sign in with an email one-time code and may self-register. The staff app and the back office use `shouldCreateUser: false`, so only invited people can sign in there. The local email template shows the 6-digit code.
- **Next.js `cacheComponents` is off.** The scaffold turns it on by default; the back office reads auth cookies on every request, so it is left off until the storefront phase, when cached public pages are worth it.
- **Bundle identifiers** are `ist.stor.customer` and `ist.stor.staff`, from the domain stor.ist. They cannot change after the first upload to a store.
- **Mockup vs plan.** The customer mockup shows home delivery with a delivery day. The plan leaves delivery out of the pilot and uses collection windows at the unit, so the app will follow the plan: "Bring home" books a collection window.

## Phase 1: Inventory core and labels

- **Supabase CLI pinned in the repo** (`supabase` dev dependency, 3.7). The globally installed CLI 2.75 left the gateway pointing at a stale storage container after `db reset`, which made the reset exit with a 502. CLI 3 fixes that but replaces `config.toml` with `config.jsonc`, so the config was ported to the v3 format with the same ports and settings. All scripts and CI call the pinned CLI.
- **Shelves and spots get QR labels too.** The plan lists bin, item and bag labels, but the intake loop ends with "scan the shelf", so `label_target` also has `shelf` and `spot`.
- **`transition_item` is in the `private` schema**, so clients cannot call it directly; every RPC checks permissions and then calls it. A trigger on `items` refuses status changes outside `transition_item`, and location or label changes outside the scan RPCs, so nothing can skip the rules or the scan trail. Items can only be created through internal functions.
- **Moving a bin** changes the bin's parent shelf. Items keep pointing at the bin, so they move with it through the tree. The move writes one `bin_moved` event for the bin and one `moved_with_bin` event per item, so each item's history shows it.
- **A bin belongs to one customer at a time.** Scanning another customer's item into a bin with an open rental is refused. The first item into an empty bin or spot opens a rental for its owner.
- **Oversized items** cannot go into bins; they are stored in a spot with `move_item`, which also takes arriving (`in_transit`) items to `stored`.
- **A small item that leaves its bin** for anywhere that is not a bin must get its own label in the same call (`move_item` with `p_new_label_code`); otherwise it is refused with hint `needs_label`, which the staff app uses to prompt for a label.
- **Label codes** are 8 characters from an alphabet without look-alike characters (no 0/O, 1/I/L). Scanning accepts the bare code or the full `/l/<code>` URL, in any case.
- **`inventory` view** (`security_invoker`) joins owner, location, shelf and label codes for searching, and still obeys RLS.
- **Customers can read the locations that hold their own items**, so the app can show "Bin B-14". They cannot see the rest of the tree.

## Security review (after Phase 1)

An independent review of the Phase 0–1 SQL found nothing critical: no path let a customer or anonymous caller escalate a role, read another customer's rows, or change an item's status, place, label or owner. Fixed in `20261220021000_privilege_hardening.sql`, with tests in `07_hardening.test.sql`:

- **Functions are closed until granted.** Every `private` function had Postgres's default EXECUTE for PUBLIC. They were not reachable through the API (only `public` is exposed), but they would be the moment anything exposed them. Now only the role checks RLS needs, and pure helpers that read no data, are executable, and new functions start closed.
- **Staff can no longer move a bin by editing `locations.parent_id`.** That skipped the scan log. Staff can rename and re-zone; moves go through `move_bin_to_shelf`.
- **Oversized items cannot be put in a bin by editing the size.** A trigger checks it.
- **Photo records** always record the signed-in user as the uploader, must point into the item's folder, and staff can add intake, listing and door photos (staff and admins sometimes do the pickup themselves).
- **Drivers no longer read the location tree.** Phase 4 gives them their pickups only.
- **A retired item label no longer opens the owner's item.**
- The `inventory` view is select-only for clients.

Accepted for the pilot, not changed:

- Staff see every site's data. The plan says "their site". Add a site scope if teams should not see each other's sites.
- `lookup_label` tells any signed-in user whether a code exists. Codes have about 40 bits of entropy (31^8), so guessing is impractical. `/l/<code>` should get a rate limit with the rest of the public pages in Phase 8.
- A location or item that appears in the scan history cannot be deleted, because history is append-only. Admins will see an error; retiring locations comes later if it is needed.

## Phase 2: Staff intake app

- **The phone chooses the ids.** Each new item and photo gets its id on the phone. `intake_item` with an id that already exists returns that item, so a call replayed from the offline queue changes nothing. A bin already on the scanned shelf is left alone, and re-binding the same label is a no-op. Together these make every queued step safe to send twice.
- **The offline queue** (`packages/core/src/queue.ts`) is kept on the phone and sent oldest first. It stops at the first step that cannot be sent yet, so a photo or a shelf move never overtakes the item it depends on. A step the server refuses (an unknown label, an oversized item in a bin) is parked with everything later for the same item, and staff see it under "need a look". Retry or refuse is decided by the Postgres error code, not the HTTP status: PostgREST returns 500 for a raised `P0002`.
- **No signal at the bin.** Staff say whether the label is a bin or a floor spot, and the server checks when the queue sends. At the shelf step, the bin's own label is refused on the phone, because the server would refuse it later.
- **Recent customers are kept on the phone** (the last 20), so intake can start without signal. Search and adding a customer need a connection.
- **Adding a customer is an edge function** (`create-customer`), because creating a sign-in needs the admin API. It checks the caller's token itself (`verify_jwt: false` in config, `getClaims` in code), returns the existing customer for a known email, and refuses an email that belongs to a team member.
- **Intake fee.** A ledger is needed now for the intake fee, so `ledger_entries` arrives in this phase, not Phase 5. A positive amount is owed by the customer and a negative one is in their favour. An idempotency key stops double posting, and the table is append-only. A trigger posts the fee the first time an item becomes `stored` (`intake:<item id>`). Admins can waive it per household (`profiles.intake_fee_waived`), for the pilot. The amount comes from `settings.intake_fee_cents`.
- **Item labels at intake are optional and not in the app loop.** Items sit in a labelled bin; `move_item` asks for a label when a small item leaves its bin (Phase 1).
- **Photos** are shrunk to at most 1600 px (JPEG 70%) and kept in the app's document folder until they upload, so they survive the app closing. They upload to `item-photos/<item id>/<photo id>.jpg`.
- **Sizes offered** follow the container: small, medium or large for a bin; large or oversized for a floor spot.
- **The staff app's web build is a test harness.** Playwright runs it with Chromium's fake camera playing a video of real label QR codes, which tests scanning, the loop and offline sync in CI. The native app is the product; the web build keeps photos in memory.

## Phase 3: Customer app

- **Customer actions are four RPCs**: `update_my_item`, `sell_item`, `withdraw_item` and `bring_home`. Each locks the item, checks that the caller owns it, and moves it through `transition_item`, writing a `status_changed` scan event in the same transaction. Selling needs a name, a lowest price of at least $1, and an asking price no lower than it. Changing the price of an item already for sale is the same call. Taking an item off sale keeps its prices, so selling it again starts from them.
- **The lowest price is the customer's.** The mockup shows only "Your price". The plan also asks for a floor, so the sell panel has a second stepper, "Lowest price you would take", that starts at $40 against a starting asking price of $50 and can never be above the asking price.
- **Bring it home requests the return now.** The item goes to `return_requested`; booking a collection window arrives with pickups in Phase 4. The mockup's delivery-day picker is not built: the plan says customers collect at the unit.
- **The bill card is a preview, not a statement.** `bill_preview()` works out this month in Nelson time (America/Vancouver): storage for each rental that overlaps the month at the prices in `settings` (prorated only if `settings.prorate_rentals`), plus this month's intake fees, minus this month's sale credit less the selling fee. Statements and payment come in Phase 5. Staff can preview any customer's bill; customers only their own.
- **Customer photos reuse the `customer_pre` photo kind.** Owners can add photos to their own items until they are sold, into the item's folder. A separate kind was not worth a second enum value.
- **Notifications go through an outbox.** A trigger on items writes a row to `notifications` when something arrives, sells or is ready to collect (statements will add theirs in Phase 5). The `send-notifications` edge function claims a batch (`claim_notifications`, service role only, `skip locked`), sends it through Expo's push service, records the result, and forgets phones Expo reports as gone. It runs with the service key only. In production a `pg_cron` job will call it every minute; locally, `EXPO_PUSH_URL` points at a stub the integration test runs, so nothing leaves the machine.
- **Push tokens** belong to whoever signed in on that phone last (`register_push_token` upserts). Registering needs the EAS project id, which exists only once the app is built with EAS; until then the app skips registration quietly.
- **Accessibility checks run in CI**: the customer app's web build goes through axe (WCAG 2.1 AA, including contrast) and a 44-pixel touch-target check on the gallery and the item screen.

## Phase 4: Pickups and collection

- **Pickup days are set per site.** `locations.pickup_weekdays` (one or more, 0 = Sunday … 6 = Saturday) and `locations.pickup_notice_days` (how far ahead to book); see "Several sites and cities". The app offers the next four pickup days, or the next eight for a site with several a week. One open pickup per customer at a time; a customer with more to send cancels and rebooks, or the driver adds things at the door.
- **Booking a pickup creates the items** as `expected`, with ids chosen on the phone, so sending it twice changes nothing. The customer can add photos (`customer_pre`) once booked. Cancelling a pickup leaves its things `expected` ("Awaiting pickup"), because the status table has no way back from `expected`; they can go on the next pickup.
- **Customers tap what they have instead of typing a list.** `PICKUP_CHOICES` in `packages/core` holds the kinds; each one counted becomes one `expected` thing, so the driver can label each. A rough count is fine: extra ones are added at the door, and ones not handed over stay "Awaiting pickup" and are counted again on the next booking. A size is set only where the kind settles it. The last pickup's address is filled in.
- **At the door** the driver puts a new label on each thing, scans it and takes a verification photo (`door_scan`, photo kind `door_verification`). That binds the label and moves the thing to `in_transit`. A thing the customer forgot to list is added at the door with a name and size. The customer then confirms the count on the driver's phone (`sign_off_pickup`): the count must equal the things scanned, and anything not scanned stays "Awaiting pickup". Door scans, photos and sign-off go through the staff app's offline queue, in that order. Drivers see only the pickups given to them, and the things, photos and customer names on those.
- **Labels can be typed.** Every scanner in the staff app has "Type the code instead", for torn or wet labels. The code form replaces the camera at the top of the screen, because the phone's keyboard covers anything below it. The binding logic moved to `private.bind_label_internal` so a driver's door scan can bind without the staff check; `bind_label` keeps it.
- **Only a scan into a bin or spot stores a thing.** `receive_item` (bin or spot label, then the thing's label) is the only way from `in_transit` to `stored`; it reuses `move_item`, so rentals open as at intake. Sign-off does not store anything.
- **Collection windows** are set by admins in the back office, with a number of bookings each (a household is one booking, whatever it collects). Customers pick a window when they tap Bring it home; that books it and moves the things to "Coming home" in one step. A thing already coming home (from Phase 3) can book a time from its screen. Buyers' bookings arrive with orders in Phase 6 (`collection_bookings.order_id`, foreign key added then). Cancelling a booking leaves things "Coming home" so another time can be booked.
- **The pick list** (`pick_list(site, date)`) is every thing on a booking at that site whose window starts that day there, sorted by locker, shelf and bin or spot; the staff app and the back office both group it that way. Pulling a thing (`pull_item`) moves it to the collection shelf and marks it ready (the "ready to collect" notification follows). A small thing that shares its bin's label gets its own label as it leaves the bin.
- **Handover needs a booking.** `hand_over` refuses anything without an active booking (hint `not_booked`, shown as "Not booked. Do not hand this over."). The owner's ready thing becomes `returned`; a buyer's sold thing becomes `handed_over` once orders exist. The label is retired, and the booking is completed when everything on it has gone.

## Phase 5: Billing, credit and payouts

- **Stripe test mode only, through a stand-in locally.** No Stripe account was connected during the build. Locally and in tests the edge functions talk to a small stand-in for the Stripe API (`packages/api/integration/stripe-stand-in.ts`, port 55398) with a made-up `sk_test_` key, configured in `supabase/config.jsonc`. The shared Stripe client refuses `sk_live_` and `rk_live_` keys unless `STRIPE_ALLOW_LIVE=yes` is set on purpose. To try a real Stripe sandbox, put its test key and webhook secret in the edge function secrets and leave `STRIPE_API_URL` empty. Stripe SDK 23, API version `2026-11-18.endive`.
- **Card on file: Stripe Checkout in setup mode.** The app asks the `billing-card` function for a Checkout page (`mode: setup`, CAD, cards only, with Link hidden: Link saves no card digits, so Money said "No card yet" after it) and opens it in the in-app browser. The card is recorded only when the `checkout.session.completed` webhook arrives: the function fetches the SetupIntent's card, makes it the customer's default, and stores the brand and last four digits. Stripe's pages send people to `/app-return` on the web app, which tells them to close the page; the app reloads when the browser closes. Someone who started on the website goes back to the page they came from (`/money`, `/pickups`, `/drop-off` or `/deliveries`).
- **Statements: the ledger decides, Stripe moves the money.** On the 1st (pg_cron, 01:00 at the unit) `run_statements` posts each rental's storage for the month just ended as a ledger entry, then gathers every entry not yet on a statement (storage, intake, adjustments, sales, commission, payments) onto one statement per customer. The amount due is the customer's ledger balance, if positive, so credit is always applied first; `credit_applied` and `carried_in` show how. Admins can also make a month's statements from the dashboard; making them twice changes nothing.
- **Part months are prorated by day** (setting `prorate_rentals`, on): a bin is charged for each day it is open, the first and last days included, divided by the days in the month. Rounded to the cent. The running bill in the app uses the same rule.
- **Tax is a ledger entry** (`tax`) on storage and intake, at `storage_tax_rate_bps`, which stays 0 until an accountant confirms. Sales tax is a setting for Phase 6 orders.
- **Charging:** the `charge-statements` function (daily at 09:00 at the unit, or "Charge bills due now" in the dashboard) claims due statements, marking them `processing` so two runs never charge one, and makes an off-session PaymentIntent with the saved card. The idempotency key is the statement and attempt number. The outcome is recorded from the response and again from the webhook; both paths are idempotent (the payment ledger entry is keyed on the PaymentIntent id).
- **Failed payments** retry after the days in `settings.payment_retry_days` (3, 5, 7), then stop, and show in the dashboard. The customer gets a push each time and can change their card, which tries again straight away. An unpaid statement is carried into the next month's statement, not charged twice.
- **Webhooks:** one function, `stripe-webhook`, verifies the signature, stores the event id and ignores repeats. If a handler fails the id is forgotten so Stripe's retry runs it again. Handled: `checkout.session.completed`, `payment_intent.succeeded`, `payment_intent.payment_failed`.
- **Sale credit** is posted by `private.post_sale` (called by orders in Phase 6): the sale price as credit and 30% commission as a debit, both with `available_at` at the end of the 14-day return window. It counts toward the bill at once. What can be paid out is the credit left after everything owed, counting only entries past their window. Card and eBay fees on a sale are absorbed by STOR.IST out of its 30% (open decision default), so they are not charged to the customer.
- **Payouts use Stripe Connect with Accounts v2:** a recipient configuration with `stripe_transfers`, the Express dashboard, and fees and losses collected by the platform. Money moves as separate charges and transfers, since a payout is credit from many sales, not one charge. The first payout request sends the customer through Stripe-hosted onboarding (v2 account link). The app checks the account's `stripe_transfers` capability when they come back. A request is for everything payable, at least the $25 minimum, one open request at a time. An admin approves it in the dashboard: the database checks the credit is still past its window, the function checks the capability is active, makes the transfer (idempotency key `payout:<id>`), and posts the `payout` ledger entry once. If Stripe gives no answer the payout stays approved, and approving again repeats the same transfer request. It is never marked failed when the money may have moved.
- **Card customers are v1 Customer objects**, not v2 accounts with a customer configuration. Most customers never sell, and Checkout setup mode works with Customers directly. A customer who also gets paid out has both a Customer and a connected account.
- **Settings page.** Prices and rules were editable only in the database until now. `/admin/settings` lets admins change prices, commission, return window, payout minimum, tax rates and retry days. Staff can see it but not change it.
- **Scheduled jobs need two Vault secrets per environment:** `project_url` and `service_key`. Without them the charge and push jobs do nothing (the statements job is plain SQL and always runs). They are not set locally; use the dashboard buttons there.
- **The checks used five customers made in the test** (`supabase/tests/10_billing.test.sql`), with dates in November 2026: whole-month bins and spots, a bin from mid-month with intake fees, a sale covering the bill, a bin emptied mid-month with a goodwill credit, and a failed October bill carried forward. Each statement is compared with the hand calculation written in the test.
- **Security review fixes (before commit).** An independent review found no way for a customer, staff member or driver to change what they owe, but found failure-path risks, now fixed:
  - **Charges are capped.** A charge is never more than the customer owes at the moment of charging. If credit or a payment arrived after the statement, the charge is lower, or the statement is settled.
  - **Stuck charges are retried safely.** A charge stuck in `processing` for an hour is claimed again with the same attempt number, so Stripe sees the same idempotency key.
  - **Unclear Stripe errors are not failures.** No answer, or a 5xx, leaves the statement in `processing` instead of marking a failure and charging again under a new key.
  - **Late reports don't override.** A late failure report for an earlier attempt does not override the attempt in flight.
  - **The webhook checks who an event is about.** It ignores events from connected accounts and checks the PaymentIntent's Stripe customer owns the statement. Refunds (`refund.created`) and disputes (`charge.dispute.created`) on bill payments put the amount back on the customer's balance, once each.
  - **Payouts can't transfer twice.** Each payout's transfer carries `transfer_group: payout:<id>`, and approval looks for an existing transfer in that group before making one, so re-approving after a day cannot transfer twice. A payout is marked failed only on a clear refusal from Stripe, never on an idempotency conflict.
  - **Narrower access.** `claim_statement_charges` is callable only with the service key. A scheduled job counts as the service only in a direct `postgres` session. Clients lose access to the `net` schema, where queued job requests carry the service key in their headers.
  - **Left as is:** staff can see any customer's running bill (`bill_preview`), as in Phase 3, so they can answer questions at the unit; the ledger itself stays admin-only.

## Phase 6: Storefront

- **What the shop shows.** The shop reads one public view, `storefront_items`: for-sale things that have a price and a name. It has title, description, price, size and listing photos, and never the owner or the location. The view runs with its owner's rights on purpose; visitors (`anon`) have no other way to read items.
- **Which photos are public.** Only staff intake and listing photos of things for sale. Owners' own photos taken at home are never published, because they may show the inside of a home, except of a thing that its owner sells from home (see "Sold straight from home"): the form tells them that all its photos show. The `publish-listing-photos` job runs every minute: it copies photos into the public `listing-photos` bucket while a thing is for sale and removes them once it sells or is withdrawn. The shop view hides a sold thing at once; its photo files go within a minute.
- **No hold at checkout.** Opening Checkout reserves nothing. The sale is decided when Stripe reports the payment: `record_storefront_payment` locks the item row. The first paid buyer gets the order, the item becomes sold, and the owner's credit goes through `private.post_sale`, all in one transaction. Anyone who paid a moment later is refunded automatically, with one refund per Checkout session (idempotency key `storefront-refund:<session>`); every payment is recorded once in `storefront_payments`. I chose this over holding the item during checkout: it keeps a buyer who leaves the checkout page from blocking a sale, and refunds should be rare at pilot volume. Checkout sessions expire after 30 minutes.
- **Lowest price.** A payment below the owner's lowest price is refunded rather than sold. That covers a price lowered after the page was opened.
- **Buyer accounts.** Buyers don't sign in. The order link in their receipt carries a random secret (`/orders/<token>`). On that page they see the order and book or move a collection time; it goes through the `storefront-order` edge function, and the page is kept out of search engines. Buyer bookings use the same collection windows and capacity as customers. `collection_bookings.order_id` now has its foreign key.
- **Collection of a sold thing.** Staff pull a sold thing to the collection shelf and it stays `sold`. Handover moves it to `handed_over`, and the order is marked collected in the same transaction.
- **Cancelling an order.** An admin can cancel and refund an order before handover. The full payment is refunded, the owner's credit and the commission are reversed, and the thing goes back on sale. Returns after handover are not built yet; they need the item checked back in, and are planned with the Phase 8 staff guide.
- **Card fees.** Card and channel fees are kept on the order (`channel_fees`) and absorbed by STOR.IST, per the open-decision default. The fee is not yet filled in for storefront orders; Stripe's balance transaction has it, and recording it is left for the eBay work in Phase 7.
- **Email.** The database queues emails in `emails`, and `send-emails` sends them every minute. Locally it posts to Mailpit's send API, so nothing leaves the machine. In production it will use Resend: set `EMAIL_API_URL=https://api.resend.com/emails`, `RESEND_API_KEY` and `EMAIL_FROM`. Emails are plain text, with no tracking.
- **Search engines.** Pages are server-rendered on each request, so a sold thing disappears at once. Item pages carry schema.org `Product` data (used condition, CAD, in-store pickup), a canonical address and Open Graph data. There is a sitemap of things for sale, and robots.txt keeps out /admin, /orders, /l and sign-in.
- **Abuse.** The Checkout and order functions are public. Rate limiting is planned for Phase 8, with the one for /l/.
- **Test runs.** Integration test files now run one at a time, because two of them start the Stripe stand-in on the same port. The web end-to-end test runs the stand-in too and stubs Stripe's hosted page in the browser, so it never reaches stripe.com.

## Phase 7: Cross-listing

- **One listing row per item per channel.** `listings` stores two things: what the item says the listing should be (`goal`: listed or ended) and what the channel has (`status`: pending, active, ended or failed). A trigger on items keeps the goal up to date:
  - putting a thing up for sale queues it on every enabled channel;
  - a change to price, title or description re-queues it;
  - leaving `for_sale` (sold anywhere, withdrawn, coming home) pulls every listing.

  Each change raises a version number. A sync that raced a newer change leaves the listing pending, so nothing is lost.

- **Where the channel adapters live.** The plan puts the channel interface (`publish`, `update`, `end`, `handleSale`) in `packages/core`. It is in `supabase/functions/_shared/channels/` instead, because the sync runs in Deno edge functions, and those cannot import the Node workspace packages without a build step. The pure eBay mapping (`ebay-mapping.ts`) has no imports, so the vitest unit tests in `packages/api` run it directly. In the interface, `handleSale` became `ordersSince`: the channel reports paid orders, and one database sale path (`private.record_sale`) handles them.
- **One sale path.** An eBay order and a staff-recorded Facebook sale go through `private.record_sale`. It locks the item, creates the order with the channel's fees, marks the item sold, posts the credit and commission (`post_sale`) and emails the owner, all once per channel order id (`channel_orders`). Storefront payments keep their own entry point, because of the automatic refund, but lock the same row. Marking the item sold pulls every other listing through the trigger; the storefront view hides it at once.
- **An eBay order for a thing that already sold elsewhere** is not a second sale. It is recorded as a conflict, and the eBay listing shows as a sync problem that names the order: staff cancel and refund it in Seller Hub. An automatic eBay cancellation was left out until the sandbox confirms the cancellation API.
- **Sync timing.**
  - `sync-listings` runs every minute (pg_cron). A change to an item also triggers a run at once through pg_net when the Vault secrets are set.
  - Each run publishes listing photos first, then reads eBay orders, then works through the listings. Reading orders first means a thing just sold on eBay is never relisted.
  - A storefront sale therefore ends the eBay listing within a minute.
- **Failures and retries.** A failed sync retries automatically after 1, 4 and 9 minutes. After that it stays failed, with eBay's message, in the Listings page under "Sync problems", with a Retry button. An offer that eBay created before publishing failed is kept and reused, never duplicated.
- **eBay orders are found by polling.** The poll reads `getOrders` filtered by last-modified time, every minute, with a 2-minute overlap; repeats are ignored. The plan's push notifications are not built: I could not confirm an order notification topic in eBay's current docs (the Fulfillment and Notification pages refused automated reading). Polling every minute meets the backstop requirement on its own. Adding notifications is a follow-up once the sandbox account exists.
- **What was checked against eBay's docs.** These were checked in eBay's published Inventory and Taxonomy API specs:
  - the inventory item, offer, publish and withdraw calls, and the Content-Language header;
  - the condition `USED_GOOD`;
  - listing duration `GTC`, which is the only duration eBay supports for fixed-price listings;
  - category suggestions on tree `2` (eBay Canada).

  These were not, and must be checked in the sandbox:
  - the Fulfillment order fields (`orderPaymentStatus`, `lineItems[].sku` and `total`, `totalMarketplaceFee`, `buyer`);
  - the sandbox host `api.sandbox.ebay.com`;
  - the refresh-token flow.

  The eBay address is a setting (`EBAY_API_URL`). The functions refuse eBay's production API unless `EBAY_ALLOW_PRODUCTION=yes`.

- **Categories.** In production a thing's category comes from eBay's category suggestions for its title. eBay says suggestions return boilerplate in the sandbox, so `EBAY_CATEGORY_ID` sets one category for every listing there. Categories that require item specifics (such as Brand) will fail to publish and show as sync problems with eBay's reason.
- **Photos.** Only published listing photos are sent to eBay, as public URLs, so `PUBLIC_SUPABASE_URL` must be set. A thing with no listing photo is held back with "Needs a listing photo" rather than listed without one.
- **Pickup or shipping on eBay: for you to decide.** The plan asks to confirm eBay's local-pickup requirements before choosing. eBay's in-store pickup page returned 404 and the fulfillment policy rules could not be read, so I could not confirm them. The code doesn't depend on the choice: it uses whatever fulfillment policy `EBAY_FULFILLMENT_POLICY_ID` names. The open-decision default (local pickup only) means making a pickup-only fulfillment policy in Seller Hub. **Confirm it is allowed for these categories on eBay Canada before going live.**
- **eBay setup, done once by hand in Seller Hub (sandbox first):**
  - opt in to business policies;
  - create the payment, return and fulfillment policies;
  - create an inventory location for each site, and put its key in **Back office → Locations** (the first site's is `nelson-unit`);
  - set the edge secrets: `EBAY_API_URL`, `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET`, `EBAY_REFRESH_TOKEN`, the three `EBAY_*_POLICY_ID` and `PUBLIC_SUPABASE_URL`;
  - turn on "List things for sale on eBay" in Settings.

  eBay listing is off by default (`settings.ebay_enabled`).

- **Facebook Marketplace.** As the plan says, there is no automation (Meta's listing API is partner-only).
  - Things for sale queue under "Post on Facebook" on the Listings page, with buttons to copy the title, price and description and links to download the photos.
  - Staff post by hand and paste the post's address back; only facebook.com addresses are accepted.
  - A change in price or details asks staff to update the post.
  - When a thing leaves sale, staff get a "Take down on Facebook" task and a push notification (`take_down`).
  - A Facebook sale is recorded by staff ("Record Facebook sale", paid at handover) and runs the same sale path. Its fees are 0.
- **Fees.** eBay's marketplace fee for the order is recorded in `orders.channel_fees`. STOR.IST absorbs it, per the open-decision default; the owner's credit is the sale price less the 30% commission.
- **Tests.** An eBay stand-in on port 55397 (`packages/api/integration/ebay-stand-in.ts`) answers the calls the sync makes. The integration tests cover:
  - listing, then a price change;
  - a storefront sale ending the eBay listing;
  - an eBay sale marking the item sold and pulling the storefront listing and the Facebook post, recorded once over repeated polls;
  - a late eBay order showing as a problem;
  - a failure retried by staff.

## Phase 8: Pilot hardening

- **Error tracking (Sentry).**
  - Back office and shop: `@sentry/nextjs`. Set up through `instrumentation.ts`, `instrumentation-client.ts` and `app/global-error.tsx`, following Sentry's Next.js manual setup.
  - Both Expo apps: `@sentry/react-native`, with its config plugin, Metro config and `Sentry.wrap` on the root layout.
  - Every edge function: a shared `serve()` wrapper (`_shared/sentry.ts`) that reports unhandled errors and answers with a plain 500.

  How it is configured:
  - Nothing is sent without a DSN: `NEXT_PUBLIC_SENTRY_DSN`, `EXPO_PUBLIC_SENTRY_DSN`, and the `SENTRY_DSN` edge secret. Local runs and tests send nothing.
  - `sendDefaultPii` is off, and Session Replay is left out, so customers' names, addresses and screens stay out of reports.
  - Traces are sampled at 10%.
  - Source maps upload only when `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT` are set.
  - The edge functions use the Deno SDK with default integrations off and one scope per error, as Supabase's guide advises: the SDK cannot separate requests that share a worker.

- **Backups verified by a test restore.** `pnpm db:restore-check` dumps the whole database, the way a Supabase backup does, and restores it into a scratch database on the local stack. It then compares:
  - the row count of every table in public, private, auth and storage;
  - the ledger total;
  - that every item still has its owner.

  It uses the Postgres 17 tools inside the local database container. Given a dump file (`pnpm db:restore-check <file>`), for example one downloaded from a staging or production backup, it restores that file instead and runs the same checks. It never writes anywhere but the local scratch database. pg_restore reports errors on platform-owned objects (realtime functions, extension internals); those exist on any Supabase stack and do not affect the data. Supabase's daily backups (and PITR, if bought) are the backup itself; this script is the check that one restores. Run it on a real backup before the pilot (it is in the dry-run list).

- **App store builds.** Each app has an `eas.json` with three build profiles:
  - `development`: a development client;
  - `preview`: internal distribution, for testers' phones;
  - `production`: store builds, with the build number set remotely and incremented.

  Each profile uses EAS environment variables of the same name. `eas submit` sends Android builds to the internal testing track as drafts. iOS goes to TestFlight once the App Store Connect app exists.
  - EAS projects (decided in review: Expo account `hubrik`): `@hubrik/storage-customer` and `@hubrik/storage-staff`. `owner` and `projectId` are in each app.json. Android signing keys were generated by EAS and are kept on Expo's servers.
  - `testflight` (December 2026): store builds against staging, on the `testflight` channel.
  - A build without `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` shows "This test build is not connected yet" instead of crashing. Set both (and `EXPO_PUBLIC_SENTRY_DSN`) as EAS environment variables for the staging project before builds go to testers.
  - iOS builds need an Apple developer account. EAS asks for an Apple sign-in to make the certificates, and that only works interactively (`eas build -p ios` in a terminal).
  - The bundle identifiers are `ist.stor.customer` and `ist.stor.staff`, from the domain. They were the `ai.storage.*` placeholders until December 2026, before anything was uploaded to a store.

- **Rate limits.** A fixed-window counter in Postgres (`private.rate_limits`), cleared hourly by cron. The limits:
  - Label lookups (`/l/<code>` and the customer app): 60 a minute per signed-in customer. Staff are not limited, because the staff app looks up every label it scans.
  - Shop checkout: 60 a caller per 10 minutes, by IP.
  - Buyer order page: 60 a caller a minute, by IP.
  - Customer feedback: 10 an hour per person.

  The edge functions read the caller's address from `cf-connecting-ip`, which Cloudflare sets in front of hosted Supabase and which a client cannot forge; `x-forwarded-for` (client-settable) is only the local fallback. Check on staging that `cf-connecting-ip` arrives; if it does not, the limit can be dodged by a determined caller. If counting fails, the request goes through ("fails open"): a broken counter should not take the shop down.

- **Onboarding.** A new customer sees a three-step welcome once, after first sign-in: seeing what you own, a place for everything at home, and our storage. Organizing is the main thing, and storage has one screen, the last (Rik, Dec 28 2026). `profiles.onboarded_at` records it. Existing and seeded people are marked as having seen it.
- **Feedback.** "Send us feedback" on the Account screen opens a short form. The message is stored with the screen it came from and the app version. Sending twice keeps one (client id). Staff read it under **Back office → Feedback** and mark it handled.
- **Staff guide** is `docs/staff-guide.md`. It is plain language, matches the button names in the apps, and is meant to be printed. **Dry-run checklist** is `docs/pilot-dry-run.md`.
- **Returns after handover: built (decided in review).** You chose to add the rule. The plan's status table now has `handed_over → stored`, and `docs/build-plan.md`, `packages/core` and pgTAP 03 all say so.
  - An admin presses **Take back and refund** on a collected order. It only shows inside the return window, and the database refuses outside it.
  - The same `cancel-order` function refunds the buyer: Stripe for a shop order; eBay and Facebook refunds stay manual. It reverses the owner's credit and the commission, puts the thing back to stored with no location and no label, and emails the owner.
  - `orders.returned_at` marks a return, as distinct from a cancel.
  - The order then shows **Returned**, with a link to the item. There **Put back in storage** takes the bin or spot label, plus a new label for a spot. It calls `put_back_item`, a staff-only RPC that only accepts a returned thing with no place. That RPC hands off to `move_item`, which binds the label, starts the rental and writes the scan event.
  - Tests: pgTAP `14_returns`; an integration test (sale, collection, return, refund, re-storing); and a Playwright test of both back-office buttons.

- **The Phase 8 check is yours to run.** A dry run with a real household needs a staging project, real Stripe test keys, phones with preview builds, and a household. `docs/pilot-dry-run.md` lists it step by step. Everything it uses is covered by automated tests on the local stack. They exercise the same flows end to end, piece by piece:
  - pgTAP;
  - the integration tests against stand-ins for Stripe and eBay;
  - Playwright for the back office, the shop and both apps.
- **The dry run, automated (follow-up).** `packages/api/integration/pilot-dry-run.int.test.ts` takes one household through the whole pilot on the local stack:
  - joining, adding a card, booking a pickup;
  - the door scans and sign-off; intake into a bin and onto a shelf, and a floor spot for the kayak;
  - two sales: one in the shop, one recorded from Facebook, with the Facebook posts and take-down;
  - a collection day: two buyers and one thing coming home;
  - feedback; and a payout of the household's share less the intake fees it owes.

  Every step is a call the apps or back office make, by the person who would make it. Nothing writes to the database directly. It stands in only for a sign-in password and for Stripe's side.

  It found two problems, both now fixed:
  - **eBay and Facebook buyers had no way to book a collection time**, and a thing cannot be handed over without one. The back office's Orders page now has **Book a collection time** on those orders. It opens the buyer's order page, where staff book the time they agreed with the buyer.
  - **The dry-run checklist's statement step could not work on the same day**, because a bill covers a whole month and can only be made after it ends. The checklist now says to start the dry run at the end of a month.

  The monthly bill itself is covered by the billing integration test, not by this one.

- **Native builds, checked locally.**
  - Both apps export production bundles for iOS and Android.
  - A local Android release build of the customer app (`expo prebuild` + `gradlew assembleRelease`) compiles. On a fresh emulator it installs, starts in about 2.4 seconds, and shows the sign-in screen with no crash or JavaScript errors.

  Sentry's build steps upload source maps, and without a Sentry token and organisation they fail. On iOS that is worse than a failed build: Sentry's CLI wraps the JavaScript bundling step, so if it is told to tolerate failure (`SENTRY_ALLOW_FAILURE`) the build "succeeds" with no JavaScript bundle and the app crashes on launch. I hit this with my first fix and caught it on the simulator. Every EAS profile now sets `SENTRY_DISABLE_AUTO_UPLOAD=true` instead, which runs the normal bundling and skips the upload.
  - Builds checked locally after the fix: the customer and staff apps as Android release builds and as iOS simulator release builds. Each installs and opens to its sign-in screen with no crash.
  - To get readable native stack traces in Sentry, set `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT` as EAS environment variables and remove `SENTRY_DISABLE_AUTO_UPLOAD` from `eas.json`. Then check that a build still opens.

  Two limits:
  - Release builds refuse plain HTTP. The local stack (`http://127.0.0.1`) is unreachable from a release build, but staging and production Supabase are HTTPS.
  - Uploading to TestFlight and Google Play internal testing still needs your Expo, Apple and Google accounts.

- **Staging server: `storage-staging`.**
  - Lives in the Supabase organization "rik's projects", which is linked to Vercel. Region `ca-central-1`. Project ref `klsgitfddgurpihydyke`, URL `https://klsgitfddgurpihydyke.supabase.co`. You chose this organization in place of a separate hubrik one.
  - All 12 migrations are applied with `supabase db push --remote=klsgitfddgurpihydyke --skip-vault`. Vault secrets are skipped because `config.jsonc` holds the local stand-in values. Seed data is not loaded, so staging has no test users.
  - The database password is in `supabase/.env.staging.local`, which git ignores.
  - Both EAS projects (`@hubrik/storage-customer`, `@hubrik/storage-staff`) have `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` set for the preview and production environments.
  - The edge functions are deployed. Their secrets are limited to `PUBLIC_SUPABASE_URL` and `EBAY_ITEM_URL`, plus the ones Supabase sets itself. `supabase secrets set` also copied the local stand-in values from `config.jsonc`, so I removed those again.
  - Admin user: `admin@storage.test`. Its password is in `supabase/.env.staging.local`. Users made through the Auth admin API get their `app_metadata` role after the profile trigger has already run, so they start as customers. I set this profile's role to admin directly.
  - Still to set up before the dry run:
    - Function secrets that need your accounts: `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` from a Stripe sandbox, `RESEND_API_KEY` and `EMAIL_FROM`, the eBay sandbox keys and policy ids, and `SITE_URL` once the web app is hosted.
    - Staging's auth email settings.

## Gaps from staging testing (December 2026)

- **Receiving a pickup takes a photo.** Picked-up things never had a shop photo, because door photos are private. **Receive a pickup** now takes one after each scan, saved as an `intake` photo. With no signal the phone cannot tell which thing a label is on, so it stores the thing without a photo; scanning it again later adds one.
- **Shop photos can be added in the back office.** A thing without its own label (a return put back in a bin, or anything received before the photo step) could not get one in the staff app. The item page has **Add shop photo**, and **Put back** asks for a new photo. Both save a `listing` photo, which the shop shows before `intake` ones. The browser shrinks the picture and drops its location data, then uploads it straight to storage.
- **Labels go on bins, shelves and spots in the staff app** (**Label a bin or shelf**), through the existing `bind_label`. It needs a connection, because it is set-up work done before the day starts.
- **The shop reads the return period** through the `storefront_settings` view, the only setting visitors can see. When it is 0 or cannot be read, the shop says nothing about returns.
- **Sold things stay `sold` when pulled**, so the pick list counts a sold thing as pulled once it is on a shelf.
- **Time zone data matters.** BC stopped changing its clocks in 2026 and stays at UTC-7. A Node release with older time zone data saves collection times an hour late in winter, so run the web app on a current Node.

## Fixes from the UI review (December 2026)

- **Address and contact belong to a site.** There will be several locations, and later several cities. A site has its own `address`, `city`, `phone` and `email`, edited in **Back office → Locations**. A buyer's order page and receipt show the ones for the site their thing is at, or was last at once it is handed over. An empty one is left out, never guessed. The shop shows only the city before someone pays.
- **Buyers see why they were refunded**: someone else bought it first, they returned it, or the order was cancelled. The reason staff type is for staff, and buyers do not see it.
- **Hand over has two steps.** `handover_check` reads what staff should check and changes nothing. `hand_over` is unchanged and checks everything again.
- **"Bring it home" can be undone** until staff pull the thing: `return_requested` to `stored`, through `keep_stored`. It also gives up the collection time. Once the thing is on the collection shelf (`ready`), only the time can change.
- **Changing a collection time is one step** (`move_collection`), so a new time that turns out to be full never loses the old one.
- **Names and notes save as they are typed.** An emptied name keeps the old one.
- **Things from a cancelled pickup** stay `expected`, and are offered again on the next pickup with the same ids.

## Several sites and cities (December 2026)

- **A site opens when it has a time zone.** Until then customers do not see it and it takes no collection times. Its time zone, pickup days, days of notice and eBay location key are in **Back office → Locations**. No pickup days means no pickups. Nothing is filled in for a new site; the existing one kept Vancouver time, its pickup day and `nelson-unit`.
- **Collection times and pickups belong to a site** (`site_id`). Owners and buyers are offered only times at the site their thing is at, and the database refuses any other. Staff type times on the clock at the site.
- **Things can move between sites**, except one with a collection booked: its owner or buyer would come to the wrong place. A thing for sale that moves has its listings sent again, as they name the city. eBay's documentation does not say whether a live listing's inventory location can change, so check that in the sandbox; if eBay refuses, the listing shows the error under **Listings**.
- **Bills stay on one clock** (`OFFICE_TZ`, America/Vancouver). One bill covers a customer's things at every site, so months cannot start at different times. Back office records (orders, labels, feedback) use it too.
- **The driver's "today" is the phone's date**, since a driver is at the site they drive for.
- **The shop names a city only when it has to.** One city: "Local finds from Nelson". Several: "Local finds near you", with a button for each city and the city under each thing.
- **Customers choose a place only when there is more than one** with pickups. The same goes for the site buttons in the back office and the staff app's pick list.
- **Not built:** staff limited to one site, and prices per site.

## Before the first household (December 2026)

- **A rental ends the moment its bin or spot is empty**, including when the last thing goes to the collection shelf. That day is still charged; later days are not, and another customer can use the bin at once. A trigger on `items.location_id` does it, so every way of moving a thing is covered. If the same customer refills the bin the same day (or the same month, when part months are not prorated), the old rental carries on, so no day is charged twice. The migration also ended rentals whose bin was already empty, on the day the last thing left.
- **Disputes on shop sales.** An open dispute holds the owner's payout for that sale and stops the handover, but the credit still counts on their bill. Losing the full amount undoes the sale, like a cancel. A part loss, or a part refund made in Stripe, only shows on the order, and an admin decides who bears it. Stripe's inquiries (`warning_…`) count as open for a sale but take nothing off a customer's bill. A dispute we win on a bill payment puts the payment back.
- **The Stripe webhook needs these events as well:** `charge.dispute.updated`, `charge.dispute.closed`, `charge.dispute.funds_withdrawn` and `charge.dispute.funds_reinstated`. Without them an open dispute never ends here.
- **Bills and failed payments are emailed**, not only pushed. A customer with no card is told to add one, not that their card failed.
- **A card before the first pickup** (`settings.card_required`). A trigger on `pickups` checks it, so it covers every way to book. Bookings made earlier are not affected.
- **Unpaid bills at the counter warn, they do not block.** Holding someone's things over a debt depends on the storage agreement and BC's Commercial Liens Act, so that is a decision for you and a lawyer. `handover_unpaid` is separate from `handover_check`.
- **Lowest price** (`settings.minimum_price_cents`, $45 to start with). Things already for sale keep their price until it is changed. The local test data sets $1 and no card, so older tests still read as written.
- **The storage agreement and privacy policy live in the database** (`legal_documents`), as plain text with every version kept. An admin publishes a new version in **Back office → Terms**, so a lawyer's changes need no developer. Version 1 of each is my draft and says so wherever it is shown. **The liability limit is left open in the draft**: it needs your insurer and lawyer.
- **Accepting is recorded with the version and time** (`agreement_acceptances`). The customer app asks at the first booking (Rik, Dec 28 2026; it was after the welcome before), and again at the next booking after a new agreement is published. A trigger on `pickups` refuses a booking without it. Intake by staff is not blocked, because the offline queue must never lose a thing.
- **Deleting an account** starts in the app (Account) or on the website (`/delete-account`, which Google Play asks for). It is refused, with the reasons, while anything is open: things with us, a sale in its return window or in dispute, a payout, an unpaid or not yet made bill, or credit we owe. The `delete-account` function then takes the name, contact details, addresses, card, photos and messages out, and removes the sign-in and the Stripe customer. Bills, sales, payouts and scan history stay, without a name. Names of things stay too, because they are on bills and orders.
- **Their Stripe payout account is not deleted**, because it is theirs with Stripe and Stripe keeps its own records.
- **Suggestions from photos** (`suggest-details`). The customer taps **Suggest from the photo**, sees a name, notes and price range, and chooses whether to use them. Nothing is sent or saved without a tap, their own notes are never replaced, and a photo taken at the door is sent only when the thing has no other (Rik, Dec 26 2026: the button is on every thing the customer can change; a pickup list is separate, see below). It uses Claude Opus 5.6, up to three photos a time and 100 suggestions a day for each person (`settings.ai_suggestions_per_day`; it was 30 until Rik raised it on Dec 26 2026). An admin can take the limit off for one customer (`profiles.ai_unlimited`), which also covers lists from photos. **It is off** (`settings.photo_suggestions`) until the `ANTHROPIC_API_KEY` secret is set and an admin turns it on. Anthropic keeps what is sent for up to 30 days, and the draft privacy policy says so.
- **Production is prepared, not created.** `docs/production.md` lists the steps, costs and backups. Creating it costs money and needs your accounts. `scripts/backup.sh` copies the database and the photos off Supabase, because its own backups leave the photos out. Copies are kept for 30 days, which is also what the draft privacy policy says about deleted accounts.

## Marketplace, step 1: trust (December 2026)

- **Staff check a thing before it is in the shop.** When an owner sells a thing it becomes `for_sale` as before, and waits in **Back office → Ready to list**. `items.listed_at` marks that staff checked it. The shop, checkout, eBay and Facebook all need it. `list_item` refuses a thing without a photo, a name, a category, a condition and a price. Taking a thing off sale clears it. A sale cancelled before collection keeps it, because the thing never left us.
- **Things already for sale leave the shop when the migration runs**, and wait in the queue. Nobody has checked their condition yet.
- **Four conditions** (like new, very good, good, worn), each with one sentence that staff and buyers both read, in `packages/core/src/condition.ts`. Categories are a table, so that a new one needs no code.
- **What the owner or the photo suggests is a guess.** It fills in the form for staff, and the owner cannot change it once a thing is listed.
- **eBay always gets `USED_GOOD`**, because the grades it accepts depend on the category. Our own words for the condition go in the condition description and the listing text.
- **Questions go through us.** The buyer writes from the thing's page, staff tidy the question and answer it, and both show there. The owner and the buyer never see each other's details. An email is optional, is only used to send the answer, and is erased when we answer or remove the question. Ten questions an hour from one address, and 20 open ones for a thing.
- **The return period starts when the buyer collects.** `orders.return_window_days` keeps what was promised when they paid, and `return_window_ends_at` stays empty until handover. The owner's credit still comes off their bill at once, but it can be paid to their bank only after the thing is collected and the period has ended. Ledger entries never change, so `payout_position` reads this from the order.
- **Buyer terms** are a third document next to the agreement and the privacy policy. Version 1 is my draft and says so.
- **The shop shows each site's city, phone and email.** The street address still comes only after paying.
- **A sold thing keeps its page for 90 days**, with similar things on it, so an old link is not a dead end. Search engines are told to leave it out.

## Marketplace, step 2: find (December 2026)

- **One search, in the database.** `search_shop` finds, filters, sorts and pages for the website and the app alike, so they cannot disagree. It looks at the name, brand, category, description and condition note, in a private table that triggers keep up to date. Accents, plurals and part words match. A small list of words that mean the same (`private.search_synonyms`, such as couch and sofa) can grow without code.
- **When nothing matches exactly, it shows what is close,** by spelling or by at least half of the words, and says so.
- **Every filter shows how many things it would leave,** and one that would leave none is hidden. On 1,000 made-up things a search took under a tenth of a second.
- **Filters are in the address** (`/search?q=kayak&condition=good`), so a search can be shared and the Back button works. They apply on "Show results", not at each tick, so a phone does not reload over and over. The forms also work before the page's code has loaded.
- **Search engines get the home page, "everything" and each category.** Searches and filtered pages are marked not to be listed.
- **The home page is now** search, categories, then the newest eight. "Price just dropped" waits for price drops in step 4.
- **Lists load a small copy of each photo** (640 px at most, about a tenth of the size). The job that publishes photos makes it, two a minute, because one takes over half a second of the two a function may use. Until it is ready, or if a file cannot be read, lists show the full photo.
- **The app keeps your place** in the Shop list after looking at a thing, up to 96 things.

## Stuff, step 1: find (December 2026)

- **Your own things are searched on the phone, not in the database.** A customer has hundreds of things at most, and they are already loaded, so results follow every letter. The shop's search stays in the database. Both read words the same way (every word must match: as it is, then as a part, then as a misspelling) and share one list of words that mean the same (`same_words()`).
- **Owners set the category and brand of anything they store,** until staff have checked it for the shop. Most stored things have no category yet, so the filters include "No category yet" and "Details missing".
- **The main photo** is the one the owner picks, or else a listing photo, one from intake, their own, and last the one from the door. The choice is kept on the photo (`item_photos.is_main`), not as a link from `items`: a second link between the two tables would break "a thing with its photos" requests, also in apps already installed. The shop does not use it.
- **Every photo gets a small private copy** (`thumb_path`), made by the same job as the shop's, with the shop first: two photos a minute in all. Until then the list shows the full one. The phone keeps photos it has shown, and drops them on sign-out.
- **"Stored over 6 months"** counts from the day the thing was added, because nothing records when someone last looked at or used it.
- **Photos first, then the view and order used last,** kept on the phone.

## The name and the logo (December 2026)

- **The app is called STOR.IST.** It was typed STOR.iST until December 24, 2026, when Rik's new logo and guide ("Pine v6") settled on capitals. The logo itself is never typed.
- **The logo is path data in `packages/ui/src/logo.ts`,** so the website and both apps draw the same shapes. An orange cube stands for the dot. The apps use the guide's Small version, which is for 160 to 280 px; below 160 px the guide says to use the cube alone.
- **The customer app and the shop have an orange cube on pine, the staff app one on ivory,** so a phone with both apps shows which is which.
- **Labels carry the cube and the name up the left edge,** outside the blank margin the QR code needs, in black. The whole logo is too fine to print that small. Labels already printed still work.
- **The apps' own colours and fonts have not changed.** Only the logo, icons and splash screens use pine, ivory and orange.
- **The legal documents got a new version each time the name changed,** because a published version never changes. Customers accept the storage agreement again before their next pickup.
- **Names people do not see are as they were:** Expo slugs and link schemes, package names, the Supabase projects, the sender address and Stripe's integration ids.

## Money and Shop tabs in the customer app (December 2026)

- **Everything about money is under Money:** this month's bill (moved from Stuff), the card, payouts and past bills (moved from Account). Account keeps contact details, feedback, the agreement, sign out and deleting the account. Emails and messages that said "go to Account" now say Money.
- **Search on Stuff** looks at the name, notes, place and status of the things already loaded, so it needs no request. Every word typed must match. The counts on the buttons follow the search.
- **The Shop tab shows what other customers sell**, from the same public view as the website (`storefront_items`), without the customer's own things. The view never says who owns a thing. A thing appears once staff have checked it, and shows the same condition words as the website.
- **Buying in the app opens the same Stripe page as the website**, in the in-app browser. The buyer books a time to collect from the link in their email.

## Several emails on one account (December 2026)

- **Extra emails get copies, the main one signs in.** Every email we send to the main address also goes to each extra one. Supabase keeps one sign-in email per person, so signing in with any of them would need our own sign-in service. That can be added later.
- **An extra email is confirmed with a 6-digit code** before it is on the account: 15 minutes, five tries, six codes an hour. An email belongs to one account only, and cannot open a second one.
- **Whether an email already has an account is only said after the code,** so nobody can use this to find out who our customers are.
- **Any confirmed email can become the main one.** The old one stays as an extra and is told, so a change by someone else is noticed. It is also told when an email is added.
- **An account that was never opened** (someone typed the email at sign-in and stopped) gives way when its owner adds that email elsewhere. One that was opened has to be deleted first.

## One photo for a whole pickup (December 2026)

- **The driver photographs everything at once** (**Photograph it all**). `list-pickup-photo` sends the photo to Claude Opus 5.6 and gets back a name, a size and a place in the photo for each thing. The driver ticks what is going, fixes names, packs it all in one bin and scans the bin. Nothing is saved before that scan.
- **Things in a packed bin have no label of their own,** like small things at intake. They share the bin's, and get one if they later leave it (`needs_label`). Something too big for a bin still gets its own label at the door.
- **A blank label starts a new bin** at the pickup's site, named with the next number across all sites (`B-004`). A driver can add a bin only this way.
- **A line on the booking becomes the first thing found for it.** "A bunch of things" turns into "Pink climbing rope", and the rest are added. Otherwise the line would stay behind as still to be picked up, and things cannot be deleted because their history is kept.
- **At the unit, one bin scan and one shelf scan store everything in it** (`receive_bin`).
- **A packed bin has one intake fee, $10** (`settings.bin_intake_fee_cents`; Rik, Dec 23 2026), however many things are in it. A thing with its own label still pays the fee for a thing ($3). Two loads into the same bin at one pickup are one fee.
- **Each thing keeps its own piece of the photo,** cut out on the phone and saved as a door photo. The owner sees it; the shop never does, because it can show a home. A thing for sale still needs a proper photo.
- **It is off** (`settings.pickup_photo_lists`) until the `ANTHROPIC_API_KEY` secret is set and an admin turns it on. This is a separate switch from suggestions, because this photo can show the inside of a home, and the driver takes it, not the customer. The draft privacy policy says so. The customer's name and address are never sent. When it is off, or there is no signal, the driver types the list and packs the bin the same way.
- **When the AI gives no answer, the message says whether trying again helps** (`_shared/ai-problem.ts`; Dec 31 2026, when the monthly spending limit of the Anthropic workspace was reached). Paused: our account is refused, so type it. Busy: it passes in a minute. The limit is set in the Anthropic Console, and every AI feature stops when it is reached.
- **The photo is sent at the largest size Claude reads without shrinking it,** so the places it gives match the photo the phone cuts up.

- **Or one photo of each thing** (**Snap each thing instead**; Rik, Dec 23 2026). The camera stays open and each photo is read on its own while the driver goes on, three at a time. The same function does it (`one: true`), with a smaller photo and less thinking, and up to 600 a day for each person. A thing whose photo cannot be read, or that has no signal, stays on the list with its picture, to name by hand or try again. A thing with no name is never packed.

- **The same at the unit** (**Start intake**; Rik, Dec 23 2026), for someone who brings things for their bin. It asks `list-pickup-photo` with no pickup, which only staff can. Everything ticked goes in through the offline queue, each thing with its photo, its brand and model (`set_intake_make`), and the usual fee for a thing. With no signal the one-at-a-time screen opens instead, because the names need one.

## Changing the list at a pickup (December 2026)

- **Until the customer signs, the driver can change anything:** rename a thing, take it out of its bin or off its label (`in_transit` back to `expected`), or take it off the list. These need a signal, so a change is never half done.
- **After the customer signed, the list is opened again first** (`reopen_pickup`), and they sign for the new one. What they signed before is kept in `pickup_past_sign_offs`, with the names of the things, and no longer counts. This stops once anything from the pickup is stored, or the customer has booked again.
- **A thing taken off the list is hidden, not deleted** (`items.removed_at`), because its scans are kept. Nobody sees it any more, and booking it again brings it back.
- **A label that was taken off is retired.** It is torn or lost by then, and a new one is a cent.
- **One pickup can fill several bins,** new or existing. Each is a load of its own, and each has the packed-bin fee, also when the bin already had things in it from an earlier pickup.
- **A scan the server refused does not count.** The phone counts only what the server has or has not answered yet, and the customer cannot sign while something is refused.

## Brand and model from photos (December 2026)

- **What was read and what was guessed are kept apart** (`_shared/make.ts`). A name or logo Claude can see on the thing goes straight into brand and model. A thing it only recognises by its shape comes back as `maybe_brand` and `maybe_model`, and the app says "Maybe". A wrong model misleads a buyer, and one photo of a whole pile seldom shows a model number.
- **A guess is saved only when a person says it is right.** The driver taps **Yes, it is …**; otherwise it is dropped. In the customer app a guess is shown and never filled in.
- **A lost brand never holds up a pickup.** For a thing with its own label the brand is sent right after the scan, and the scan counts even if the brand is refused.
- **Staff still check both** before a thing goes in the shop. The shop shows the model and finds things by it.
- **Things stored before this keep what they have.** Their only photos are from the door. Since Dec 26 2026 **Suggest from the photo** works from those too, when the owner taps it.

## Asking price, condition, marks and colour (December 2026)

- **They are fields on the thing, not only on a sale** (Rik, Dec 24 2026). **Suggest from the photo** fills them in when the owner taps **Use this**, and the owner can change them. Before this the suggested condition was saved without being shown, and the price was lost unless the thing was put up for sale at once.
- **An asking price does not put a thing up for sale.** It is `list_price` on a stored thing, and the shop shows only what its owner chose to sell and staff checked. Once it is for sale, only `sell_item` changes the price.
- **Marks have a field of their own** (`condition_note`), which buyers see next to the condition. Claude lists what it can see and never says a thing has no faults, because a photo cannot show that.
- **What the owner wrote is kept:** a suggestion never replaces their notes or their marks.
- **Colour is one line of plain words,** and the shop finds things by it.

## Replacement cost, and prices at home (December 2026)

Rik, Dec 29 2026: every thing gets a replacement cost, the AI fills it in with the name, and it, the asking price and the lowest price can all be reached in the customer app. The rest here is how it was built, not yet confirmed by Rik.

- **The replacement cost is the price of the same thing new today,** in Canada, before tax. The photo that names a thing gives it, when adding and with **Suggest from the photo**. A photo taken when adding never changes one that is there, and buyers never see it.
- **Its owner can change it at any time,** also after staff checked the thing for the shop, because it is not about the sale.
- **All three prices are there for things at home too.** The least we sell for does not count there.
- **When adding, the asking price and the lowest price are not saved.** They show in grey from the estimate until the owner types their own or taps **Use this**. A saved price counts instead of the estimate in the total, so one that nobody chose would keep a wrong total after the name was corrected.
- **Things from before this have none** until someone types it or taps **Suggest from the photo**.

## What is in a bin (December 2026)

- **Looking up a bin lists what is in it,** and things can be added or removed from there. Removing asks where the thing is going, because the three answers do different things: another bin moves it, home ends its storage, and a mistake hides it.
- **A thing can go home without a booking** (`take_out_of_storage`, `stored` to `returned`), for a customer standing at the counter. One that is booked still goes through the pick list and **Hand over**. What the owner owes on past bills is shown first, as at handover, and does not stop it.
- **A thing listed by mistake is hidden, not deleted,** like one taken off a pickup. Its own intake fee is given back with an adjustment. The fee for a bin packed at the door is for the bin, so it stays.
- **Taking the last thing out ends the bin's rental,** as every other way out does.

## Photos first, then the place (December 2026)

- **Staff can start from the photos** (Rik, Dec 24 2026): snap things or choose photos from the phone, check the AI's names, then scan or pick the bin or spot. **Start intake** still starts from the customer and the bin, and is the one that works without a signal.
- **The place says whose the things are.** A bin or spot in use belongs to one customer, so the app takes the owner from it and shows the name before anything is added. Only an empty place asks for a customer.
- **The place is a labelled bin, shelf or floor spot.** Shelves came later: see "Things on a shelf".

## Staff and staff accounts (December 2026)

- **The role still decides access.** `staff_members` holds the job and personal details, and a trigger on `profiles.role` keeps it in step, so someone removed (their role becomes `customer`) loses every door at once.
- **A customer cannot also be staff with the same email,** because only the `customer` role is billed. Someone with things or bills here needs another email for work.
- **Pay is any mix of per hour, per pickup and a fixed amount each period,** each from a date on, because how staff are paid was not decided when this was built.
- **Pay periods are twice a month** (1st to 15th, 16th to the end), the longest BC's Employment Standards Act allows. All on the Vancouver clock, like the bills.
- **The app works out pay before overtime, vacation pay, tax and deductions, and never sends money.** Payroll is done elsewhere. Days over 8 hours are pointed out, since BC overtime starts there. Weekly overtime (over 40 hours) is not pointed out.
- **Recorded pay is a copy of the amounts at that moment,** and its hours and rates are locked until an admin undoes it.
- **People see only their own hours, pay and work;** admins see everyone's. Work is counted from scans, so it needs nothing extra from staff. `pickups.collected_by` is who did a pickup, which can differ from the driver it was given to.
- **Clocking in needs a connection,** so the time is the server's and not the phone's.

## Staging on the web (December 2026)

- **The website runs on Vercel with staging behind it** (Rik, Dec 24 2026): same database, still Stripe test cards. It is not production; `docs/production.md` still applies before real money.
- **Vercel settings:** root directory `apps/web`, Node from `engines` in `package.json`, functions in Montreal (`yul1`), next to the database. Variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL` and `NEXT_PUBLIC_TEST_SITE=yes`. All four are public values and are read at build time, so a change needs a new deployment.
- **`NEXT_PUBLIC_TEST_SITE=yes`** shows a notice in the shop and asks search engines to leave the whole site out. Production must not have it.
- **The edge functions have their own `SITE_URL` secret.** It must be the same address: Stripe's return pages and the links in emails use it.
- **A merge to `main` goes live by itself.** Apply its migrations to staging first, or the site runs ahead of the database.
- **Labels carry the site address.** Ones printed with `localhost` still work in the staff app, which reads only the code, but a phone camera cannot open them.

## Phone apps from the cloud (December 2026)

- **Both apps have `expo-updates`,** so most merges reach a phone without a new build. Expo's free plan has 15 iOS builds a month, and a build waits for Apple too.
- **The runtime version is a fingerprint of the native side.** An update that needs native code the installed app lacks is never offered to it.
- **GitHub Actions sends them, not Expo's own workflows,** whose free minutes would not last a busy month. It does nothing until the `EXPO_TOKEN` secret is set.
- Steps are in `docs/phone-apps.md`.

## Map of sites and lockers (December 2026)

- **A map is a floor plan seen from above,** drawn from Locations: a site with its lockers and floor spots, and each locker with its shelves and bins. It is not a street map.
- **It works before anyone measures anything.** A place without a position gets a free spot and a usual size, and the page says that it is a sketch. **Arrange** sets the real sizes and positions.
- **A room does not have to be a rectangle.** Its width and depth are the widest and deepest it gets, and parts that are not in the room are cut out as rectangles. That covers missing corners, L and T shapes and pillars. Walls at an angle are not drawn. Nothing can be saved in a part that is cut out.
- **Sizes are whole inches, shown in feet.** Dragging snaps to half a foot; a typed number is kept to the inch.
- **A site can have floors, between it and its lockers.** They are optional, so a site with one floor stays as it was. Each floor has its own plan, and the site shows them above each other, the top one first. A locker or floor spot is put on a floor in the back office without a scan, since what is in it stays in it. Pick lists name the floor before the locker.
- **A shelf is the whole shelving unit, and can have levels.** Each bin on it then has a level (1 is the lowest) and a place along it. From above, bins that are stacked are drawn across the shelf, with the top level first. Until a shelf has levels, its bins are drawn in order of name.
- **A shelf from the front is as you see it from the middle of the room** (Rik, Dec 26 2026). Place 1 (`bin_slot`) is the top or left end of the shelf on the map. Facing a shelf on the left or bottom half of the map, that end is on your right, so the front is drawn the other way round (`slotOneOnRight`). The map itself does not change, and a shelf that moves to the other side of the room turns around by itself. Until the shelf is on a measured map, place 1 is on the left.
- **Scanning a bin onto another shelf forgets its level,** because the scan says which shelf and not where on it. The map gives it a free place until someone arranges it. In the same way, a shelf, or a bin that stands on the floor, loses its position when it moves to another room, and keeps its size.
- **An area can be resized on the map of the floor or site it is on** (Rik, Dec 27 2026): drag a corner, or type its width and depth. It is the same size as on its own map. It does not get smaller than what was put in position in it. One with corners cut out is resized on its own map, because the cut-outs have to change with it. `save_map` changes an area's size only when the plan says `resize`, so a plan that only moves things never does.
- **Places may overlap on the map.** The page points it out and still saves, since one shelf can hang above another. Nothing may go through a wall.

## Customers in the back office (December 2026)

- **Staff see every customer, only admins change one** (Rik asked for the tab and editing, Dec 24 2026). It is the same rule row security already had.
- **An admin can give a customer a new main email without a code,** because it is for someone who cannot read the old one. It goes through `change-main-email`, so the old email is told and stays as an extra one.
- **An admin can take an extra email off** (`remove_customer_email`), because one that was typed wrong would keep getting someone's bills.
- **Deleted accounts are not listed.** Their bills and history stay.
- **A customer's page has three parts: Details, History and Stuff** (Rik, Dec 24 2026). The number on Stuff is the same as in the list of customers: things at a site now. Things not here yet and things that are gone are one choice away.
- **Search under Stuff works like search in the customer app** (`findThings`), over all of one customer's things, so it finds the same things and forgives the same misspellings.
- **History is put together from the records we already keep,** with no table of its own. Scans in a row that did the same to several things are one line. Bills and payouts show for admins only, as everywhere else.

## Moving one thing (December 2026)

- **Move is on the thing's page in both places** (Rik, Dec 24 2026): the back office, by choosing from a list, and the staff app, by scanning. In the staff app it used to sit behind "Remove it from", and was missed.
- **The back office offers only bins and spots that are empty or already the owner's,** and says when a move starts a new rental.
- **On a spot a thing needs its own label,** as `move_item` has always asked. A thing that was added straight to a spot may still share the spot's label.
- **Things that are sold or waiting to be collected are not moved here.** The pick list and Hand over do that.

## The back office menu (December 2026)

- **The menu is on the left, and slides out on narrow screens** (Rik, Dec 24 2026). Below 1024 px wide, tablets held upright included, there is a Menu button at the top instead, so tables keep their room.
- **Map is always shown under Locations,** set in a little, so it is one tap away. The second row of links is gone.

## Things on a shelf (December 2026)

- **A thing that is about as big as a bin and does not fit in one can stand straight on a shelf** (Rik, Dec 25 2026). Any size is allowed there, because the staff can see what fits.
- **It is paid for by the thing, not by the shelf.** Customers share a shelf, so the rental names the thing (`rentals.item_id`, kind `shelf`). It moves with the thing from shelf to shelf and ends when the thing leaves. One that comes back the same day is not charged twice, as with bins.
- **The price is its own setting,** `shelf_price_cents`. It starts at $15 a month, the same as a bin. Rik has not confirmed the amount.
- **It always needs its own label,** since the shelf's label does not say whose it is.
- **The front pick shelf and the collection shelf are free.** Things go there because it suits us.
- **The storage agreement names things on a shelf,** so it has a new version, which customers accept before their next pickup.
- **The map does not show where along a shelf such a thing stands,** only that the shelf has it.

## Scanning in the back office (December 2026)

- **One scan at a place does what the label calls for** (Rik, Dec 24 2026): a blank label is attached to the place, a thing moves into the bin, or onto the shelf or spot, and a bin moves onto the shelf.
- **It says what it read and asks first.** Labels come on sheets, so the camera can catch the one beside it, and replacing a label cannot be undone.
- **The camera picture stays in the browser.** The QR code is read there with `jsqr`, because Safari has no reader of its own.
- **The same limits as Move and the staff app:** a thing on its way out is left to the pick list, one that is arriving to Receive a pickup, and a shelf needs its own label before a bin is scanned onto it.

## What things are worth (December 2026)

- **Every thing gets an estimated second-hand price as it is added** (Rik, Dec 25 2026). `list-pickup-photo` gives one with the name, staff see it on the list, and it is saved with the thing (`items.estimated_value`).
- **Things added without a photo are priced from their name** by `estimate-values`, a job that runs when some are waiting: typed by hand, booked by the owner, renamed, or stored before this. It sends names, brands, sizes and condition in batches, never the owner and no photos. A failure is tried six times, further apart each time.
- **The estimate is not an asking price.** It is kept apart from `list_price`, so nothing looks as if its owner priced it, and buyers never see it. In the back office it shows as "about $45". When the owner chooses **Sell it**, the price starts from the estimate.
- **The total on Your stuff adds up what is still theirs:** the owner's own price where there is one, else the estimate. Sold and returned things are left out, and it says how many have no price yet.
- **It uses the switch for lists from photos** (`settings.pickup_photo_lists`). The draft privacy policy says that names are sent.

## Sorting things with AI (December 2026)

Rik, Dec 26 2026, approved step 1 of the plan: everything gets a category by itself. Changing many things at once, and filling in brand, colour and condition in bulk, are not built.

- **A second level called Kind, and a category Papers and keepsakes** (Rik, Dec 26 2026). A kind belongs to one category (`category_kinds`) and is optional. The shop still filters by category only.
- **A new thing gets its category from the look at its photo** that already names it (`list-pickup-photo`), so it costs no extra question.
- **The rest wait in a line** (`private.sort_queue`): typed by hand, renamed, or added before this. `sort-things` sorts them from their names in batches, then looks at the photo of the ones it was not sure of. It never sends the owner, but it does send how the same owner filed a few similar things, so their habits count. A failure is tried six times, further apart each time.
- **What it cannot place goes on Check these,** with its two best guesses as buttons. The owner has it in the app and on the website, and staff have it for stored things under Inventory. Nothing is filed on a guess.
- **A person's choice is never changed by the AI.** `items.category_by` says who chose. Changing the category by hand makes it a person's.
- **A sorting can be taken back** from the same page. That clears only what the AI sorted and nobody changed since. Only the owner, or someone who manages all their things, can.
- **Photos of a door or a closed bin are never sent by the automatic sorting.** They say where a thing is and not what it is, so a thing with only such a photo and an unclear name goes to Check these.
- **It uses the switch for lists from photos** (`settings.pickup_photo_lists`). Asking for a sorting is limited to ten times a day, except for customers whose AI limit an admin lifted.
- **Things at home are sorted too,** and stay out of the team's sight, as in all own places.

Not confirmed by Rik: Your stuff is grouped by category unless the customer picks another order, with kinds as smaller headings once a category has six things; sports shoes go with their sport; papers and keepsakes never show as "Stored over 6 months", because keeping them is the point.

## Access by site and the second sign-in step (December 2026)

Step 1 of the plan for customer-run locations. Until now everyone on the team could see and change everything.

- **A person works at sites, through `site_members`.** Role says what they may do, and membership says where. A host can later be a customer with a membership, without a new role. Admins work at every site and need no row.
- **The usual site is one of them.** Setting it adds the membership, so adding someone gives them exactly one site. When this went in, people with a usual site got that one, and people without one got every site.
- **Three layers.** Row security shows only the rows of their sites (`private.my_sites`, `my_locations`, `my_items`, `my_people`). A trigger on each table refuses a change at another site, also from inside a function that runs with more rights. Functions that return rows check for themselves. `43_site_access.test.sql` tries every staff function from another site, and fails when a new one is not in its list.
- **A customer belongs to a site once something of theirs is there:** a thing, a pickup or a collection. Until then only admins see them.
- **Staff find someone from another site only by the whole email address,** through `create-customer`. It gives back the name and email and nothing else, and the access log keeps it.
- **The second step is a code from an authenticator app** (Supabase TOTP). Texts can be redirected and cost money, and the emailed code is already the first step.
- **The database enforces it.** `is_staff`, `is_admin` and `is_driver` are false until it is done, so a team member who has only the emailed code can do nothing, whichever app they use. `require_*` answers `PT401`, which the offline queue keeps and sends again.
- **It is off until an admin turns it on in Settings,** and only an admin who has passed their own can. Anyone may set it up before that, and then it is asked of them.
- **A lost phone is reset by another admin,** which also signs the person out everywhere. The last admin is reset in the Supabase dashboard: Authentication, the user, remove the factor.
- **The access log keeps** opening a customer's page, finding one by email, changing someone's sites and resetting a second step. It is not a record of every row that was read. The same person opening the same customer again within ten minutes adds no line.

## Teams (December 2026)

Rik, Dec 25 2026: more than one person can manage an inventory or a space.

- **Every customer has a team, and the owner invites people by email.** They use their own account and say yes in the app first. Until then they see nothing.
- **Two levels:** look, or manage. Each is for everything, or only for some places (a bin or a spot).
- **The things stay the owner's.** They pay the bills and get the money from sales. The team never sees bills, the card, payouts or the owner's account.
- **Pickups need "everything",** because the home address is on them. Someone with only some places can still book a collection for the things in those.
- **A place is a `locations` row** (`team_member_spaces`), so customers' own places can be shared the same way once they exist.
- **Access is set-based:** `private.team_items(manage)` gives the things someone may see or manage, next to `private.my_items()`. A new function that a customer calls on a thing goes through `private.my_item`, which lets a manager in.
- **Limits against spam:** ten people on a team and ten invitations an hour. The invitation email uses only the letters of the owner's name, so it cannot carry a link.
- **People who work for us cannot be on a team,** and leave theirs when they start.
- **Known limits.** Someone with only some places loses sight of a thing once it is on the collection shelf. Notices go only to the owner. An invited person is asked for the storage agreement only if they book something for themselves. Saving someone's access drops places that are empty by then.

## Customers' own places (December 2026)

Step 2 of the plan for customer-run locations. Rik, Dec 25 2026: QR labels are required, and on the website customers can add and edit their locations and the map.

- **The same tables as our own sites.** A place of a customer's is a `locations` row with an `owner_id`, down to its bins, so the map, labels and search work without a second copy. `items.in_own_place` marks the things in them.
- **Private from the team, admins too.** Restrictive policies hide the places, things and labels, and `private.refuse_team` stops a change from inside a function with more rights. Looking in to help someone, with their permission, is not built.
- **Every customer has it** (since the plan for home, below). An admin can switch it off on the customer's page: then they can look but not change anything.
- **What needs a label:** each bin and floor spot, and each thing that is not in one. Things in a bin share its label. A bin takes nothing until it has one. A thing outside a bin can be listed first and waits under "Needs a label", so taking photos is not held up.
- **Customers print their own labels** on the website: 100 at a time, 500 a month. The codes are from the same series as ours, so one scan works everywhere.
- **Words for customers:** Place, Floor, Area, Shelf, Bin. In the database they stay site, floor, locker, shelf and bin. A locker was called Room until Rik's word for it, Area (Dec 26 2026): a carport or crawlspace is not a room. The home page still says rooms, and so do the messages about the plan from the database.
- **My places has two views** (Rik, Dec 26 2026): Overview, with the whole places and their floors and areas, and Full list, with everything nested as in the back office. The app remembers the one used last; on the website it is in the address.
- **What is above what** (Rik, Dec 26 2026): floors are listed and drawn from the top down, and so are the bins on a shelf with levels, each with its level. A shelf's page in the app shows it from the front, as the website did already. Levels are set on the website. A new floor goes on top; Change moves it up or down, one floor at a time, since names say more to people than floor numbers.
- **An area can become a floor, and back** (Rik, Dec 27 2026, for the crawlspace): Change has a button for it, in the app and on the website. It is the same place with another kind, so its shelves, bins, things, labels, picture, size and map stay as they are. The rest here is not yet confirmed by Rik. A floor therefore takes shelves too; in the back office shelves still go in a locker. It goes on top like any new floor. An area that was on a floor becomes a floor of the whole place. A floor with areas on it cannot become an area. Floors do not count on the free plan, as before, so an area that becomes a floor stops counting, and the way back needs room for an area.
- **A shelf, a bin and an area can become each other** (Rik, Dec 30 2026, who made a shelf that was meant to be a bin): the same buttons under Change on the website, and the customer's own AI can do it. What is in it, its label, picture, size and spot on the map stay. The rest is not yet confirmed by Rik. A shelf or bin in an area becomes an area beside it, because an area is not in an area. A bin holds only things, so a place with others in it cannot become one, nor one with something too big for a bin. The levels of a shelf are forgotten when it stops being one. The app still has only area to floor and back.
- **Nothing is charged and nothing is for sale.** Things there open no rental, post no intake fee and cannot be sold or brought home. Sending something to our storage is below, under From home to our storage.
- **Names from photos** use the same function as pickups (`list-pickup-photo`), for customers with this on: 200 photos of one thing a day. It follows the same switch in Settings.
- **The map is drawn on the website** and only shown in the app, because dragging shelves needs a bigger screen.
- **A room of ours can be handed over** with `private.give_locker(locker, owner, name)`: its shelves, bins, labels and things become the owner's, and the rentals end. It is run by hand in the database, on purpose, and refuses while anything in it is on its way or for sale.
- **On a team,** a manager with everything can add places in the app. The website shows a team member a place to look at, but only the owner changes it there.
- **Limits:** five places and 1,000 things for each customer, in `settings`.

## A customer's things on the website (December 2026)

Rik, Dec 25 2026: all stored things show on the customer website as well as in the app.

- **`/stuff` lists everything,** with us and in their own places, with the same search, filters, sorting and estimated value as Stuff in the app. The words and rules are one copy, used by both.
- **What is typed and picked is in the address,** so going back from a thing keeps it.
- **Someone on a team** picks whose things to see. Row security decides what that is; the address cannot ask for more.
- **The label of a thing** opens its page for the owner and their team, instead of a short note.

## Pickups, selling and money on the website (December 2026)

Rik, Dec 26 2026: a customer can also do these on the website.

- **Three places:** `/pickups` books, shows and cancels a pickup. `/stuff/[id]` keeps, sells or brings home a thing, changes its details and adds a photo. `/money` is the app’s Money page: this month's bill, the card, payouts and past bills.
- **One copy of the rules.** The website calls the same database functions as the app, and the words for bills, the starting prices, the days offered and how a typed price is read are shared (`packages/api`, `packages/core`).
- **When a card is required first,** the website asks for it before the pickup form, so nothing typed is lost on the way to Stripe and back.
- **The storage agreement is a tick box on the pickup form** for someone who has not accepted it yet.
- **Stripe opens in the same tab** and sends them back to the page they left. The page then waits for the webhook, and shows the card by itself. The two functions take only `money` or `pickups` as the page to return to, never an address.
- **On a team,** a manager with everything books pickups for the owner. Money is only ever one's own.
- **Still only in the app:** choosing the main photo, and moving things between places of their own.

## Plus button and menu in the customer app (December 2026)

Rik, Dec 25 2026: a slide-out menu with the customer's options, and a plus in the middle of the tabs that guides them through adding something.

- **Account moved from the tab bar to the menu.** Five tabs keep the plus in the middle with labels that fit: Stuff, Pickup, Add, Money, Shop. The menu has all of these, and places of their own, Account, team, feedback and sign out.
- **The menu is short** (Rik, Dec 30 2026): My stuff, My places, Camera, Transfer, Money, Shop, then the account lines. Scanning is on the Camera tab and at the top of My places, and having a bin delivered is Deliver under Transfer.
- **The menu is a layer over the tabs,** opened with the button next to each title. It needs no new native code, so it reaches phones as an update.
- **Add stuff starts with the things, then asks where they go** (Rik, Dec 27 2026; before that the place came first). They take a photo of each or type a name, and then pick a place of their own (or make the first one), scan a bin, or choose our storage. The list waits on the tab until it is saved or booked, but not after the app closes.
- **Adding always shows what is going on** (Rik, Jan 1 2027), in a green box above the buttons: getting the photos from the phone, adding photo 3 of 20, finding names, saving. The iPhone closes its picker at once and hands over the photos only when it has them all, so before this many photos looked as if nothing happened. They now come as they are on the phone, not converted first. If one cannot be had, none come, and it says so.
- **The same list goes on a pickup.** Its photos are sent once the pickup is booked. With a pickup booked already the list cannot be added to it: the driver adds the things at the door.
- **Someone without places of their own** sees only the pickup. "Add things" on the page of a place still knows its place, so it does not ask.
- **A first name leaves out a comma after it,** since some names are typed as "Rik, Jansen". The name itself stays as typed.

## Swiping through photos (December 2026)

Rik, Dec 26 2026: tapping a photo of a thing under Stuff or in the Shop opens all its photos full screen, to swipe through, in the customer app and on the website.

- **In a list, a button on the photo opens the photos, and a tap anywhere else opens the thing** (Rik, Dec 27 2026; before that the whole photo opened the photos). It shows how many there are. The photos have a "See details" button too. In the List view the photo is too small for a button, so the whole line opens the thing, and its photos open from there.
- **The main photo is first,** then the oldest. In the shop the order is the shop's own.
- **Links to private photos are made when someone looks,** not for the whole list at once. Until then the small copy from the list shows.
- **In the app the photos are a layer, not a Modal,** because iOS does not open a screen while a Modal is still closing. It needs no new native code, so it reaches phones as an update.
- **Choosing the main photo in the app** is now a button under the photo, since a tap opens it.
- **The item screen has no small photo beside the name** (Rik, Dec 26 2026): the photos are right under it. The close button stays level with the first line of the name, however long the name is.

## Home page and one menu on the website (December 2026)

Rik, Dec 26 2026: a home page that gets people to the app, the shop on its own page, one menu everywhere, and a user menu.

- **The shop is at `/shop`.** `/search`, `/items/[id]` and `/orders/[token]` stay where they were, so links in emails and on shared things keep working. An old `/?city=` link goes to the search.
- **One header, `SiteHeader`,** on every page outside the back office. What it holds depends only on who is signed in, never on the page. Visitors, and the team: Shop, How it works, About us, Contact. Customers: My places, My stuff, Transfer, Money, Shop.
- **The circle at the top right shows initials.** Its menu has Account details and Sign out, and Back office for the team. Signing out leads to the home page.
- **Account details (`/account`)** is the app's "Edit your account": name, phone and emails. The team can change a name and phone there.
- **My team (`/account/team`)** is under Account details in that menu (Rik, Dec 26 2026). It does what "Your team" does in the app, and invitations from others are answered there too. The words are one copy, in `packages/api/src/teams.ts`. People who work for us have no team, so they do not see it.
- **"Print labels" moved** from the menu to the pages of My places.
- **The home page, second round (Rik, Dec 26 2026):** the title is "The art of keeping things"; the buttons are "Get the App" and "Create an Account"; the app is shown in an iPhone; cards for Organize, Move, Sell and Buy. The screen in the iPhone is a picture of the real app with sample things in it, and the photos of those things are AI-made. Take a new one when My stuff changes its look: `apps/web/src/app/(shop)/pictures`.
- **Accounts can be made on the website** (`/create-account`), with a name and an emailed code, as in the app.
- **"Get the app" leads to an invitation to test** until `NEXT_PUBLIC_APP_STORE_URL` is set. Then the button opens the App Store.
- **A new account starts at an empty My stuff, with two equal ways to start, as tabs** (Rik, Dec 26 2026): get the app, or book a pickup. The app is a QR code on a computer and a button on a phone. Both open `/app`, which sends an iPhone to the App Store and an Android phone to Google Play once `NEXT_PUBLIC_APP_STORE_URL` and `NEXT_PUBLIC_PLAY_STORE_URL` are set. Until then they go to `/get-the-app`, which tells Android phones to use the website.
- **The words** come from the brand messaging guide. The logo's colours are used on the home page only.

## About us and contact (December 2026)

Rik, Dec 26 2026: an about page, a sustainability commitment, a founder's letter and an investor page.

- **"How it works" moved to `/how-it-works`.** `/about` is about us. These pages share one frame, `story-page.tsx`, and link to each other.
- **How it works starts with Organizing** (Rik, Dec 26 2026): do it yourself, or have someone come and do it, booked like a pickup. Nobody can book that visit yet and it has no price, so the page says it is coming soon.
- **How it works says who does what** (Rik, Dec 31 2026): people store most things themselves, sometimes for others; we help plan pickups and drop-offs; things sell in our shop and on other sites. The page says hosting is by invitation, and that people post on other sites themselves. Change those lines when hosting opens (`hosts_open`, `host_booking_open`) or eBay can be connected.
- **Every word on About us is Rik's** (Rik, Dec 31 2026): the mission, vision, values and a part from the founder. Change them only with Rik.
- **The founder's letter and the investor page are gone** (Rik, Dec 31 2026), because About us covers it. Their addresses lead to `/about`.
- **No amount, date or terms of an investment on the website.** In BC most private sales of shares are to people one already knows or to accredited investors, so a lawyer should look before the site names a raise.
- **Contact us** gives one email address for everything, then the phone and email of each site from Back office.
- **No claims about emissions or waste avoided** until there are results, with how they were measured. Canada's Competition Act asks for proof of such claims.

## What the AI costs (December 2026)

Rik, Dec 25 2026, approved step 1 of the plan for charging for AI use: write down every use and what it cost. Nothing changes for customers, and no price, free amount or limit is decided here.

- **Every question to Claude goes through `askClaude`** (`functions/_shared/ai-use.ts`), which adds a line to `ai_uses`: what for, who asked, whose thing it was, tokens and cost. Answers that are declined or cannot be read are written down too, because we pay for them. An answer that never came (a timeout) is not, so Anthropic's bill can be a little higher.
- **The cost is worked out when the answer comes,** in millionths of a US dollar, from Anthropic's price list in that file. When a model or its price changes, change it there. A model without a known price is saved without a cost, counted apart in the back office and reported to Sentry.
- **It is shown in US dollars,** as Anthropic bills it, so no exchange rate has to be kept.
- **If a line cannot be saved, the person still gets their answer,** and the error is reported.
- **Whose thing it was is not always known.** One question can price things of several customers, and staff at the unit photograph things before saying whose they are. A photo for a place of one's own counts for the person's own places, or else for the one owner whose things they manage.
- **Lines are never changed or removed,** and only admins read them. They hold no photo, name or text.

## Loading screen (December 2026)

Rik, Dec 26 2026: the logo and "The art of keeping things." show in the middle of the screen each time either app starts.

- **The phone's launch screen and ours show one picture,** `assets/images/loading.png`, at the same size and place. The phone shows it before our code runs (`expo-splash-screen` in `app.json`); `loading-screen.tsx` keeps it up while the app loads, for at least a second and a half.
- **It shows when the app starts, not each time someone switches back to it,** so staff do not wait between scans.
- **Pine for customers, ivory for staff,** as on the icons. The line is part of the picture, because Helvetica Neue is not on every phone.
- **On Android the phone's own launch screen keeps the cube alone.** Android cuts that picture to a circle. Ours follows with the logo and the line.
- **"My stuff" and "My places"** are the names in the customer app and on the website, also inside sentences ("3 things in My places").

## Dark mode in the phone apps (December 2026)

Rik, Dec 26 2026: dark mode in both apps, in the website's pine and ivory.

- **It follows the phone** until someone picks Light or Dark: in the customer app's menu, and under My account in the staff app. The choice is kept on that phone.
- **The colours keep their names and change shade,** as on the website: `darkColors` in `packages/ui`. Screens take them from `useColors()` and `themedStyles()` in `lib/theme.tsx`, never straight from `packages/ui`, or they stay light.
- **What lies on a photo or the camera is the same in both** (`photoColors`).
- **The launch screen follows the phone, not the choice,** because the phone shows it before our code runs. The staff app's is pine in dark; the customer app's always was.
- **It needs a new build of each app:** following the phone is a setting inside the app itself (`userInterfaceStyle`).

## Dark mode on the website (December 2026)

Rik, Dec 26 2026: "Create a dark mode for the website".

- **It follows the device,** until someone uses the switch in the menu. That choice is kept in the browser. Choosing what the device does anyway forgets the choice, so the site follows the device again.
- **Every page outside the back office.** The back office stays light: its layout has `data-light-only`. The phone apps have their own (above).
- **One list of colours,** in `apps/web/src/app/globals.css`. The colour names keep their role, not their shade: `white` is a card, or the text on a filled button. New pages are dark without extra work, as long as they use the names and not colour codes. `dark:` is for the few exceptions.
- **The shades** are the dark ones from the brand kit: pine, ivory and orange, with lighter greens, blues and reds for text.
- **A small script in the head** picks light or dark before the page is drawn, so it does not flash. Pages can still be made ahead of time, which a cookie would prevent.
- **Printed pages are always light.**

## The home page's story and prices (December 2026)

Rik, Dec 25 2026: people organize at home first, then move things out to us as needed. Organizing at home is free for one room and 50 things, and $15 a month for as many as they like. The storage prices may be shown publicly. Nelson, BC is the pilot community.

- **Storage prices come from Settings,** through the public view `storefront_settings`. When they cannot be read, the page leaves that part out.
- **The home plans have buttons since they opened to everyone.** Their price and what is free come from Settings the same way.
- **A pickup is $20 in Nelson,** one price per trip however many bins (Rik). The page reads it from the place, under Locations in the back office.
- **Nothing on the page says how things are guarded or what we pay for damage.** That waits for the owner, the insurer and the lawyer.
- **The main button is "Create an Account"** until the app is in the App Store. Then it is "Get the App".
- **Public pages use Helvetica Neue where the device has it,** and Arial otherwise, because the font is licensed. The back office keeps Inter and Space Grotesk.
- **The photos of rooms, things and the lake are made with AI,** as samples until there are real ones.
- **Everyday things in a gallery at the top (Rik, Dec 26 2026):** eleven pictures of one gallery wall, made to line up, so that only the things on the wall change. They fade from one to the next, 7 seconds each, in an order drawn anew for each visit (`hero-order.ts`). The next one is downloaded only when its turn is near. There is a pause button, and they stay still for someone whose device asks for less motion. The photos are AI-made.

## Title and tab bar slide away in the customer app

Rik, Dec 26 2026: scrolling down slides the top of the screen up and the tab bar down, and scrolling up brings both back. The cube beside the title is bigger (36, was 22).

- **They follow the finger** and finish on their own when it lets go. `slide-away.tsx` does it: a tab uses `SlidingScreen`, any other screen that scrolls uses `SlidingPage` (or `BackScreen`, which has it).
- **What slides is the title row and what was fixed with it:** on My stuff also the search, and whose things are shown.
- **Nothing in the top part scrolls sideways.** iOS 26 blurs the edge of a scroll view near the top of the screen, and after going back that blur covered whose things are shown. Those buttons go onto a second line instead.
- **They come back by themselves** on opening a tab, and when a search or filter leaves too little to scroll.
- **On My stuff the search is right under the title,** and the card about sorting with AI and the estimated value are below it, at the top of the list (Rik, Dec 26 2026; for an evening the cards were above the search).
- **Both cards can be swiped away,** to either side, and are back the next time the app is opened (Rik, Dec 26 2026). That is when the app starts again, not when someone returns to it while it is still running. Nothing is saved. With a screen reader the card has an action, Put away.
- **They stay put while a screen reader is on,** which cannot point at what is off the screen.
- **Every other screen that scrolls does the same** (Rik, Dec 26 2026): the Back button and title, or the name and Close button of a thing, come back on the way up without going to the top. Only the welcome steps and the agreement scroll as before, since they have no buttons at the top.
- **Whether a tab is open comes from `useIsFocused`,** not `useFocusEffect`: right after signing in, the first tab is not told that it has come into view, and the bars stayed put until another screen was opened.

## Plan for home (December 2026)

Rik, Dec 26 2026: people organize their home first, then move things out to our storage as needed. Free is one space and 50 items, and one space is one room. A subscription of $15 a month has no limit.

- **What counts:** rooms and things in places of their own. Shelves, bins and labels are free, and what we store never counts. A place such as "Cabin" is not a room, so as many places as rooms are free; otherwise places without rooms would get around the limit.
- **Over the limit, nothing is lost.** They see, move, rename and remove everything. Only adding stops.
- **Price and limits are in Settings** (`home_plan_price_cents`, `free_rooms`, `free_things`). A new price is for new subscribers; those who pay keep theirs.
- **Stripe subscription, not a line on the monthly bill,** because it is paid in advance and the bill is paid afterwards. `home-plan` starts, cancels and keeps it. `home_plans` holds what Stripe last said: every message makes the webhook ask Stripe again, so late or repeated messages do no harm.
- **One card for everything.** The card that pays for the plan becomes the card for storage bills, and a new card moves the plan along and tries a failed payment again.
- **A failed payment does not stop the plan** while Stripe tries again. When Stripe gives up, it ends.
- **The app does not say that the website sells it.** Apple (3.1.1, 3.1.3) wants plans for app features sold as in-app purchases, and outside the US no pointers to a website. The iPhone app sells it through Apple: see "The plan in the iPhone app". Elsewhere the app only shows what the free plan has and how much is used.
- **Those who had places of their own before keep them without a limit** (`profiles.home_unlimited`), which an admin can also give on a customer's page.
- **The website offers it to customers on the free plan:** in a box on My places, and in a line above the header on their other pages. Closing that line hides it for a month, in a cookie (`plan-notice`), so the server knows and it does not flash. Nobody whose places are switched off sees it. The plan itself is in the user menu.
- **No tax is added** until an accountant says so.

## The price of a pickup (December 2026)

Rik, Dec 26 2026: a pickup in Nelson is $20, however many bins, on top of the fee for each bin ($10) or other thing ($3).

- **Each site has its own price** (`locations.pickup_price_cents`), because other cities will differ. Only admins change it.
- **What they see when booking is what they pay** (`pickups.price_cents`). A new price is for new bookings, and pickups booked before this stay free.
- **It goes on the bill when the first thing of the pickup is in storage,** once for each pickup, like the intake fees. A cancelled pickup, or one that brings nothing in, costs nothing.
- **On the bill it is part of "intake, pickups and deliveries",** and has the same tax and the same waiver for pilot households (`intake_fee_waived`).

## Having a bin delivered (December 2026)

Rik, Dec 26 2026: a customer picks a bin and has it delivered to their house, for a fee, $20 a trip. The rest here is how it was built, not yet confirmed by Rik.

- **$20 a trip in Nelson, however many bins,** the same as a pickup. Each site has its own (`locations.delivery_price_cents`), and a site without a price does not deliver. What they see when booking is what they pay.
- **Whole bins from our storage only.** Things straight on a shelf or floor spot still go home through a collection time, and places of their own are not ours to deliver from.
- **The driver takes the empty bin back,** so its rent ends that day. The customer keeps the things.
- **It goes out on the site's pickup days,** with the same notice, one open delivery for each customer.
- **It goes on the bill when it is handed over.** Nobody home, or cancelled, costs nothing. The customer can cancel until a bin is in the van; after that only the team can. The intake fee waiver for pilot households does not cover it.
- **Things for sale come off sale when it is booked.** Something already sold stays with us, and something with a collection time has to have that cancelled first.
- **A card and the agreement come first,** as with a pickup. On a team it takes "everything" and "manage", because of the address.
- **The driver's steps need a signal.** They do not wait in the queue, because the handover makes the bill.

## From home to our storage (December 2026)

Rik, Dec 28 2026: managing a place in the app is behind a settings icon at the top right of its page, instead of buttons on the page. It has the photo, size, name, move, label, sharing and removing. It replaces "Change or Move", which sat under Add things since Dec 26 2026. The same day: Shared space is a small link in brackets beside the title, and Show map one beside the number of things, instead of rows on the page. Moving something at home also offers a list for a pickup.

- **A list first, a pickup later.** `items.to_storage_at` marks what is on the list. It stays private and at home until a pickup is booked, and the pickup form starts with it. Taking it off the form takes it off the list.
- **Only the things go.** A bin or room of theirs stays at home; choosing it lists everything in it. The driver packs in our bins, and a label from home works at the door until then.
- **Booking is what shows it to the team.** From then on it is an expected thing like any other (`private.leave_home`). `items.home_location_id` remembers where it was, without a foreign key: a second one to `locations` would make the installed apps' queries ambiguous.
- **It goes back home by itself** when the pickup is cancelled (still on the list), when the driver takes it off, or when it was left behind (off the list).
- **A pickup holds 100 things.** The rest stay on the list for the next one, and so does what is listed after a pickup is booked.
- **Prices are as for any pickup.** Being on the list costs nothing.
- **Not built:** bringing something from our storage back to a place at home. It ends as returned, as before.

## Moving things on the website (December 2026)

Rik, Dec 27 2026: things can be moved on the website too, and put on the list for a pickup. The rest here is how it was built, not yet confirmed by Rik.

- **On the page of a thing at home,** and on the page of a place, where several things in it can be chosen at once. It calls the same database functions as the app.
- **Everything in a place** can go on the pickup list in one step, also what is in the bins inside it.
- **Each thing moves on its own.** When one cannot go, the others still do, and the page says how many did not.
- **Only things at home.** What we store is moved by us, or comes home from its own page.

## Photos and sizes of places (December 2026)

Rik, Dec 26 2026: add dimensions and a picture to bins, areas, shelves and so on. It is there for every place, ours and those people have at home: in the back office, on My places in the app and on the website, and in the staff app after a scan.

- **One picture for each place.** A new one replaces the old one. It is there to recognize the place, not to keep a history.
- **Bins, shelves and floor spots are in inches, rooms and sites in feet,** as people measure them. The database keeps inches.
- **The size and the map agree.** For a room, the width and depth are the ones the map already has; only the height is new. A shelf, bin or spot that gets a size is drawn that big, turned the way it was, and moved if needed to stay inside its room. If it is bigger than its room, the map stays as it was.
- **Who sees the pictures:** those of our places, the staff of that site. Those of places at home, the owner and their team, never us. They are in the private bucket `place-photos`.
- **At home, the owner and those who manage everything change them.** Others on a team only look.
- **Removing a place at home removes its picture,** and so does deleting the account.

## Billing gaps (December 2026)

Rik, Dec 26 2026: fix two gaps found while reviewing a billing plan.

- **A message from Stripe counts once it is done, not once it comes in** (`stripe_events.handled_at`). If the function stops halfway, Stripe's retry is handled after ten minutes, longer than a function can run. Until then the retry gets an error, so that Stripe comes back.
- **`check-plans` asks Stripe about every plan once a day,** and records plans, endings and payments that no message told us about. Storage bills and shop orders have no such check: a stuck bill is claimed again by `charge-statements`.
- **Payments for the Unlimited plan are in `home_plan_payments`,** not in the ledger: the plan is paid in advance and is no part of what someone owes for storage. They show under Money (only to those who have any) and on the customer's page for admins.
- **A refund or a lost dispute does not stop the plan.** Whoever refunds decides that in Stripe. Money that went back is read from the charge, so repeated messages do no harm.
- **The Stripe webhook needs one more event:** `invoice.paid`. Without it a renewal shows after the daily check instead of at once.

## The plan in the iPhone app (December 2026)

Rik, Dec 26 2026: sell the Unlimited plan in the iPhone app and connect to Apple ourselves, with Expo's free library (`expo-iap`), without RevenueCat. The rest here is how it was built, not yet confirmed by Rik.

- **One plan, two ways to pay.** `home_plans.source` says `web` (Stripe) or `apple`. Either lifts the limit everywhere, and someone who has one is not offered the other.
- **Only Apple's own answer counts.** The app (`apple-plan`) and Apple's messages (`apple-webhook`) only give us the number of a transaction. The function then asks Apple's App Store Server API about it with our own key. So the signature on a message is not checked: a made-up message only makes us ask Apple.
- **The app sends the customer's id along with the purchase** (`appAccountToken`), so a purchase reaches the right account even when the app closes before it reports it. One without an id goes to whoever restores it first.
- **One Apple Account, one subscription.** If that person later buys again from another account of ours, the plan moves there, and older payments stay where they were.
- **When a payment fails, the plan goes on for Apple's grace period** (16 days, set in App Store Connect). After that it stops, but Apple tries for 60 days in all, and when it goes through the plan is back.
- **A refund by Apple stops the plan,** unlike one in Stripe: Apple decides both. We cannot refund or cancel these; the customer does that at Apple.
- **Payments to Apple show under Money** with the full price. What Apple keeps (15% in its Small Business Program) is only in App Store Connect.
- **Apple sets the price in the app,** in App Store Connect. The price in our Settings is for the website, so a new price has to be set in both.
- **Purchases in TestFlight are tests:** no money changes hands, Apple renews them quickly and ends them by itself. The back office marks them as tests.
- **Deleting an account cannot stop a plan at Apple.** The app and the website say so before someone deletes theirs.
- **Android does not sell it.** `expo-iap` is left out of the Android build.
- **Tests.** A stand-in for Apple on port 55395 (`packages/api/integration/apple-stand-in.ts`) answers the calls the functions make. Buying itself is tried in TestFlight.

## Pickup page with four choices (December 2026)

Rik, Dec 26 2026: in the app's tab bar, Places second and Pickup in place of Money. Pickup asks which of four it is: picking up (we come), delivering (we bring it from storage), drop off (the customer brings it) or retrieve (the customer collects it). The rest here is how it was built, not yet confirmed by Rik.

- **Pickup is called Transfer** (Rik, Dec 28 2026). It has two groups: **Put in storage** (Pick up, Drop off) and **Retrieve from storage** (Deliver, Retrieve).
- **Tabs:** Stuff, Places, Camera, Money, Shop (Rik, Dec 30 2026: first Scan in place of Transfer, then Money in place of Scan). Transfer is in the menu. Labels are scanned with the Camera tab, or from the top of My places.
- **No card to My places on Stuff** (Rik, Dec 26 2026): Places has its own tab.
- **No "Hi Rik," above My stuff** (Rik, Dec 26 2026).
- **A drop-off is a pickup with a time instead of an address** (`pickups.window_id`). So the list, the labels, the count, the signature and the intake fees are the same, and staff take it in with the screens they know.
- **Dropping off is free.** The price of a pickup is for the drive. The intake fee for each bin or thing still applies.
- **Same times for bringing and collecting.** Both use the times under Collection in the back office, and each visit takes one spot, whatever it is for.
- **One pickup or drop-off at a time,** as it was for pickups: both are filled from the same list of things.
- **Nobody is paid per pickup for a drop-off.** That rate is for driving. Staff at the counter have their hours.
- **Retrieve books one time for several things** (`book_collection` could do that already). Changing a time or keeping a thing stored stays on the page of the thing.
- **The website has the same page** (Rik, Dec 30 2026): Transfer at `/transfer`, in the menu in place of Pickups and Deliveries. Its four choices are pages of their own: `/pickups`, `/drop-off`, `/deliveries` and `/retrieve`. Old links to `/pickups` and `/deliveries` keep working, and Transfer stays underlined in the menu on all four. Booking a drop-off and collecting several things at once are new there. What is booked, and what can be collected, is worked out in one place for both: `packages/api/src/transfers.ts`.

## Connecting your own AI (December 2026)

Rik, Dec 26 2026: each paying subscription customer can connect their AI to their stuff, and it can do everything the customer can do. When something costs money or cannot be undone, the AI shows it and asks in the chat first (Rik chose this). The rest here is how it was built, not yet confirmed by Rik.

- **One address for every AI:** `/mcp` on the website, a remote MCP server. Claude, ChatGPT and others that support MCP connect to it. The steps are at `/account/ai`, under **Connect your AI** in the menu.
- **Supabase Auth is the OAuth server.** The AI registers itself, the customer signs in and says yes at `/connect`, and the AI gets a token of its own for that customer. Row level security and the same functions as for the app and the website decide what it can see and do. There is no second set of rules.
- **It needs the Unlimited plan,** from the website or from Apple. Accounts that have Unlimited for free count too. When the plan ends the AI stays connected but is refused, and says why.
- **Every request is checked** (`private.check_request`, which the API runs first, a policy on files, and `getCaller` in the edge functions): is it still connected, and is there a plan. So disconnecting works at once, although a token is good for an hour.
- **The team cannot connect an AI.** It would go around their second sign-in step.
- **A yes in the chat is a code.** The tool first answers with what would happen and its price, and a code that fits only that. The AI sends it back after the customer says yes. This stops mistakes and changed prices. It cannot stop an AI that skips the question, which is why the page where they say yes tells them so in plain words.
- **What stays with the person:** entering a card or a bank account, starting the plan, asking for a payout, paying in the shop, accepting the storage agreement, adding photos, adding an extra email, changing the main email, inviting someone to the team or changing what they can do, joining or sharing with a team, adding a host's helper, and deleting the account. The AI gives the link. The database (`private.only_the_person`) and the edge functions refuse these themselves, except paying and photos, which are only left out of the tools. Supabase Auth refuses it changes to the sign-in as well. It can still take someone off a team, say no to an invitation and stop the plan.
- **A new thing a customer can do needs a tool too,** in `apps/web/src/lib/ai`.
- **Not in the phone apps yet.** Connecting is done on the website; the AI itself then works anywhere.

## An account for Apple's reviewers (December 2026)

Rik, Dec 26 2026: a demo account, `review@stor.ist`, with a fixed code instead of an emailed one. The rest here is how it was built, not yet confirmed by Rik.

- **The fixed code is the password of that one account.** The apps ask for a password only for this email. Customers and the team have none, so a fixed code opens nobody else's account, and turning it off is deleting the user in Supabase.
- **A password typed while signing up is forgotten** once the email is confirmed (`private.forget_sign_up_password`), because everyone else signs in with a code. Accounts we make ourselves, already confirmed, keep theirs.
- **The email is in the code, the digits are not.** They are only in Supabase and in App Store Connect.
- **It is an ordinary customer on the free plan,** with one area and sample things at home. So reviewers can buy Unlimited, and see nobody else's things.
- **Nothing of it is in our storage.** Bringing home and selling only show once something is stored, which the review notes explain.
- **It is filled as a customer would** (`scripts/review-account.mjs`), with the public key only.

## Asking before AI (December 2026)

Apple asks this of apps (guideline 5.1.2(i)): say that personal data goes to an AI service, name it, and get a yes first. Before this, names went for a price and a category without a question. How it was built, not yet confirmed by Rik.

- **One question for everything:** naming from photos, sorting and estimates. The same words in the app and on the website (`packages/core/src/ai-help.ts`), with what is sent, to whom and for how long.
- **It is asked where it matters,** on My stuff and where AI would help, and not on a screen that blocks the app. Everything works without it.
- **No answer counts as a no.** Existing customers are asked too. Their things stay in line, so a yes later still gets them prices and categories.
- **The answer is kept in one place** (`profiles.ai_allowed`, with when), and the database and the functions check it, not only the screens. It is changed under Account, in the app and on the website.
- **In a team, two people must have said yes:** the owner, and the one who asks.
- **A customer's own AI cannot say yes for them.** Connecting one is a yes of its own, at `/connect`.
- **At a pickup, only a no stops the driver's photo list.** That photo is taken by us, and the privacy policy says so. After a no the driver types the list.
- **Not covered:** photos that staff take at the unit before they choose whose things they are.

## Shared spaces (December 2026)

Rik, Dec 27 2026: a space can belong to the team or family, instead of to the person who set it up. The rest here is how it was built, not yet confirmed by Rik.

- **A team can have a name,** such as The Millers. Lists then show that name and "Our stuff", not the name of the person who started it.
- **A whole place, a floor or an area can be a shared space,** with everything in it (`locations.shared`, `items.shared`). What is added there later is shared too. An area can stay private in a shared home.
- **Everyone on the team sees what is shared.** Manage or look decides whether they can change it. Someone can be on the team for the shared spaces only, or also for some or all of what is the account holder's own.
- **One account still holds it** (`owner_id`): it pays the plan and storage, and gets the money from sales. Only that person can share a space or take it back.
- **When someone leaves, what they added stays** with the team.
- **Pickups and deliveries still need "Everything",** because they show the home address and there is one at a time for each account.
- **Things in our storage keep whose they were.** What goes there from a shared space stays the team's.
- **On the website, people who manage can now change places too,** as in the app. Before, they could only look there.
- **One bin can have its own owner** (Rik, Dec 30 2026): the team or one person on it (`locations.belongs_to`). Only whose the bin is changes: things in it keep their owners, and everyone on the team still sees it. Beside its name it says **Shared**, **Mine** or **Sam’s**. Not yet confirmed by Rik: who holds the account can give any bin to anyone on the team, and the person whose it is can give it back; those who manage can still move and rename it; adding to one's own bin starts with "Mine"; a bin that leaves the shared space, or whose owner leaves the team, is no longer theirs.
- **Not there yet:** giving a space of your own to a team that someone else started, handing a team over to another person, and giving a thing in our storage to another account.
- **Sharing one's own things back** (Rik, Dec 28 2026): a team works one way, from the person who started it to the members. A member can share their own things and places with that person, under **Teams you are on**, to look at or to manage. Each member decides, others on the team see none of it, and it is a seat on the member's own team, where it is changed or stopped. Nobody has to say yes again. That it is each member's choice is not yet confirmed by Rik.

## An owner for each thing (December 2026)

Rik, Dec 27 2026: someone can own a thing in a team space, and the team can own a thing in someone's own space. On the page of a thing, on the website and in the app, it can go from the person to the team and back. The rest here is how it was built, not yet confirmed by Rik.

- **Whose a thing is and where it is are two things** (`items.owner_id` with `items.shared`, and `items.location_id`). What is new belongs to whoever the place does. In a shared space the app asks "The team" or "Mine". **A move never changes the owner.**
- **A thing can only be where its owner can get to it** (`private.fits_place`): in their own places, in a shared space of a team they are on, and the team's things also in the places of anyone on the team.
- **Who sees it:** everyone who sees the place it is in. The team's things are also seen when they are in someone's private place, with the name of that place and nothing else in it.
- **Who changes, sells or removes it:** its owner. For the team's things, those who manage. Those who manage a space can move someone else's thing around in there, and no more.
- **Money follows the owner.** Someone's own thing is on their account: they pay to store it and get the money. The team's things are on the account that holds the team.
- **Giving:** a person gives their own things to their team or one they are on. Only the person whose account holds the team can give the team's things to someone; people who manage cannot take them. Everything asks first.
- **What we store changes hands only within one account,** because another account would pay for it. It has to come home first.
- **When someone leaves, or a space is no longer shared,** each keeps what is theirs. A thing its owner can no longer get to stays on its owner's list, in no place, until they choose one.
- **Sharing a space** gives the team what the account holder has in it. What belongs to others in there stays theirs.
- **The free plan** counts a thing for the account that has the place it is in.
- **The list of a team shows everything in its shared spaces, whoever owns it** (Rik, Dec 28 2026), with what the team owns elsewhere, such as in our storage. A thing that is not the team's says whose it is. **Whose it is** in the filters narrows it to the team's or one person's, and the estimated value follows that. What is in a private area stays out, and only its owner can delete a thing. "Mine" still shows only one's own things.

## Deleting things (December 2026)

Rik, Dec 27 2026: a clear and easy way to delete things from My stuff and from the AI's Check these screen, also when they were added for a pickup. The rest here is how it was built, not yet confirmed by Rik.

- **What can be deleted:** things at home, and things we did not pick up yet, with or without a booked pickup. What we store, sell or bring back cannot be, because it is still there. It has to come home first.
- **It comes off the pickup too.** When nothing is left on a pickup, the pickup is cancelled. While the driver is packing, the customer has to ask the driver.
- **From home and on a pickup means deleted from both.** Taking it off the pickup only is done under Transfer.
- **Several at once on My stuff** (Select, then tap them), and one at a time on Check these and on the page of a thing. It always asks first, and there is no undo.
- **They are hidden, not erased** (`items.removed_at`), as with things a driver takes off a list, because their history is kept.

## The storage agreement only when storing (December 2026)

Rik, Dec 28 2026: the storage agreement should only appear when a customer tries to use the storage service for the first time. Someone who only organizes their home never sees it. The rest here is how it was built, not yet confirmed by Rik.

- **It opens when they tap Book** on a pickup, a drop-off or a delivery, with the whole text. **Accept and book** makes the booking at once. **Not now** goes back to the form with everything still filled in.
- **The database decides,** as before: it refuses the booking until the version in force is accepted, and the app opens the agreement on that answer. So a new version is asked for at the next booking too, no longer when the app opens.
- **An empty My stuff starts with adding too** (Rik, Dec 28 2026): Add item next to Book a pickup, and the words above them are about knowing what you have first.
- **It can also be accepted under Account,** for someone whose team books for them, or whose things we take in at the unit.
- **Intake by staff is still not blocked,** so staff ask for it at the unit (`docs/staff-guide.md`).

## Update ready button (December 2026)

Rik, Dec 28 2026: the customer app should offer a new version, so testers don't have to close and reopen it. The rest here is how it was built, not yet confirmed by Rik.

- **It looks for a new version** when the app starts, and when someone comes back to it, at most every ten minutes. It downloads in the background.
- **Update ready** then shows above the tabs. Nothing starts again by itself. "Not now" puts it away, and the new version comes the next time the app starts.
- **Not on Add and Transfer,** where starting again would empty a form.
- The staff app does not have it yet.

## Selecting things on My stuff (December 2026)

Rik, Dec 28 2026: **Delete** on My stuff becomes **Select**, and what is selected can be deleted, moved (also to our storage, by the pickup list) or given another owner. The rest here is how it was built, not yet confirmed by Rik.

- **Anything can be selected** that at least one of the three can be done with. A button is grey when it can be done with none of them, and a line above the buttons says why. With only some, it does those and says how many.
- **The buttons float at the bottom** (Rik, Dec 28 2026), so they stay in reach however far down the list is. They take the place of the tab bar until it is done or cancelled.
- **Move** offers our storage first, then the places at home where all of them can go. It only puts them on the pickup list. Booking is a step of its own, with a link to it.
- **Change ownership** offers the team, oneself and people on the team, by the same rules as on the page of one thing, and asks first.
- **All of them or none.** `move_own_things`, `pickup_own_things` and `give_things` run the function for one thing on each, in one transaction, so no list is left half done.
- **In the app only.** The website moves several from the page of a place.

## One to-do page for places (December 2026)

Rik, Dec 28 2026: one place in the customer app for everything that needs doing: add labels to places, and put things in places. Only places and bins are listed as needing a label; a single thing gets one from its own page when wanted. There, Move it comes first, then "Is this a large item?" and the label. The rest here is how it was built, not yet confirmed by Rik.

- **To do** on My places replaces "Needs a label". It is one of the shortcut buttons at the top, with the number of tasks on it.
- **A thing has to be put away** when it is loose in a place, floor or area, or in no place at all. On a shelf, in a bin or on a spot of its own it is fine.
- **A big thing that just stands in a room** gets a label of its own ("It stays there"), and is then off the list. So is what is on the pickup list.
- **Several go together:** tick them, then scan or pick a shelf or a bin with a label, or start a new bin there.
- **Someone else's things in a shared space** are not on the list: they are theirs to put away.
- **On the website** too, only places and bins are marked as needing a label (Rik, Dec 28 2026). It does not have the To do page yet.

## Labels on any place at home (December 2026)

Rik, Dec 29 2026: a place's settings in the customer app add or change its label, and the page of a place without one says so clearly, with a button. The rest here is how it was built, not yet confirmed by Rik.

- **Areas, floors and whole places can have a label too.** Before, only shelves, bins, spots and things could. In the database all three are one kind of label, `room`, so an area that becomes a floor keeps its label. Our own lockers and sites do not get one.
- **The message** shows on areas, shelves, bins and spots. Not on a floor or a whole place, where nobody would stick one: there it is only in the settings.
- **Only a bin or spot must have a label** before things go in. For the rest it is an offer, so To do and "Needs a label" still list only bins and spots.
- **Scanning the label of an area** opens it, and when adding things it can be scanned as the place they go.

## Shortcut buttons on My places (December 2026)

Rik, Dec 30 2026: a row of four buttons above "Mine" and the team: Scan (QR code), To do (checkmark, with a number while there are tasks), Add (plus) and Labels (printer). They replace the two rows "Scan a label" and "To do". The rest here is how it was built, not yet confirmed by Rik.

- **Add adds a place,** as the camera in the tab bar adds things. The form opens at the top of the page. When the free plan is full it opens the page of the Unlimited plan where the app sells it, and is greyed out elsewhere.
- **Labels opens the website** to print a sheet, as "Print labels" further down does.
- **The number** counts the labels to add and the things to put in a place together. To do itself stays when there is nothing left.
- **Someone who may only look** sees no Add, and Labels is only for one's own places and the team's.

## The map in 3D (December 2026)

Rik, Dec 29 2026: make the map 3D, as an angled view in the customer app where the thing you look for is lit up. The flat map stays for arranging. The rest here is how it was built, not yet confirmed by Rik.

- **An angled drawing, not a 3D engine.** `room3d` in `packages/core/src/map-3d.ts` works out the blocks and their order from the same plan as the flat map, and the app draws them with the drawing library it already has. So it needs no new build of the app, and the website draws the same picture.
- **3D comes first, From above is one tap away.** Turn shows the room from its next corner. Closer makes it bigger, starting at what is lit up.
- **A bin is lit up itself,** not only its shelf, and its outline shows through what stands in front of it. If it can hardly be seen from the usual corner, the map starts at another one.
- **Map is a third view on My places** (Rik, Dec 29 2026), beside Overview and Full list, and opens in 3D. With more than one place that has something in it, buttons choose which; the fullest comes first.
- **The map page of a place links to the place** (Rik, Dec 30 2026), beside its title.
- **The website has it too** (Rik, Dec 30 2026): on the page of a place, and as Map on My places. A bin, shelf or spot has **Show on the map**, which lights it up. The back office keeps the flat map only.
- **Usual heights until someone types them:** a shelf 20 inches a level, a bin 13, a spot with things 16, a room 96. The page says so. A shelf without levels is drawn with one.
- **Walls are drawn only at the back,** and low where they would hide a part of the room. The areas on a floor have low walls all the same, to see into them.
- **Things that lie straight on a shelf are not drawn,** as on the flat map.

## Apple Watch app (December 2026)

Rik, Dec 29 2026: an Apple Watch app where someone can easily move things, such as taking something out of a bin and putting it back. The rest here is how it was built, not yet confirmed by Rik. How it works and the first build: `docs/watch-app.md`.

- **Taken out is a move, not a new status.** The thing goes to the whole place it is in, and what it was in before is read from its history. So the phone, the website and the to-do page need nothing new.
- **Where it goes out to** is as far up as the person may put it: someone who shares only the crawlspace takes a thing out into the crawlspace.
- **Every place someone sees is in one list,** their own and those shared with them, with whose it is under the name. The phone shows one at a time; on a watch, choosing first would be one more step.
- **The watch has a session of its own,** made by the `watch-sign-in` function for the phone's account. Customers only: our team signs in with a second step.
- **Written in Swift,** because React Native does not run on a watch.
- **Not in it:** adding things, labels, pickups, and anything that costs money.
- **What is used last shows first,** three bins, shelves or spots that something went into or came out of on this watch.
- **Which address someone is at** (Rik, Dec 29 2026) shows that address's places first. Someone says so once, with **I am here now** on the page of the whole place. Only for who has more than one address, and nobody is asked for their location before tapping it. The spots stay on the watch: we never get them, and signing out clears them. A phone or browser therefore does not know them either.
- **Not which room or bin.** GPS is too rough indoors, and a watch app can use neither NFC tags nor Apple's beacon ranging. A small Bluetooth beacon in each area is an idea to try first.

## Tags (December 2026)

Rik, Dec 30 2026: tag things, and filter by Sell, Repair, Donate, Store, Recycle and Garbage. The rest here is how it was built, not yet confirmed by Rik.

- **A tag is a note, not an action.** Sell does not put a thing up for sale and Garbage does not delete it. The page says so.
- **A thing can have more than one,** such as Repair and Sell. The filter shows what has any of the tags picked.
- **These six are fixed** (`thing_tag`), so that a later step can act on one, such as listing what is tagged Sell. People cannot make their own yet.
- **Stored things too,** not only those at home. Our team does not see tags in the back office.
- **Several at once** from Select in the app. On the website one at a time, from the thing's page. A connected AI can do both.

## Sell it yourself, on other sites (December 2026)

Rik, Dec 30 2026: STOR.IST has no accounts on Facebook Marketplace, Kijiji, eBay, Poshmark or Depop. People sell on their own accounts and pack and ship themselves for now. It should work for other marketplaces too, and be live by March 1. The rest here is how it was built, not yet confirmed by Rik.

- **We prepare, the person posts.** Facebook and Poshmark forbid posting by a program, and Kijiji and Craigslist offer no open way to do it. So the app gives a title, description and price that fit each site, saves the photos to the phone and opens the site's own page. Nothing is posted by us, and no money goes through us.
- **The sites are rows** in `marketplaces`, with their limits and address, so one can be added or changed without a new version of the app. "Somewhere else" takes any name.
- **eBay, and "Other marketplaces"** (Rik, Jan 1 2027): each site had a page with the same instructions. Now eBay has its own button, and all the others share one page with the words and photos to copy and a button for each site. The words there are not cut: what a site does differently (no title, a shorter text, fewer photos) is said at that site (`siteNotes`). A person can note several sites without leaving the page.
- **Things at home only.** What we store is sold through the shop, where we hand it over.
- **The words** are put together from the thing's own details (`wordsToPost`). Never in them: the lowest price, the replacement cost and where it is. Marks and faults always are, also when the text has to be shortened. The person reads them before copying, because their notes may be private.
- **They tell us** where they posted it and that it sold (`own_posts`, `own_sales`). A sold thing leaves its place, does not count for the free plan, and shows under Sold with what it went for. It says where it is still posted. "It did not sell after all" puts it back.
- **Not our sale:** no order, fee or payout. Our team does not see any of it.
- **Free for everyone** for now.
- Limits and fees of the sites are as found on Dec 30 2026. Check them now and then.
- **The same on stor.ist,** on a thing's page, and for a connected AI (`get_words_to_post`, `note_own_sale`). In a browser the photos are downloaded one by one.

## A customer's own eBay account (December 2026)

Rik, Dec 30 2026: people sell on their own accounts, and it should be live by March 1. The rest here is how it was built, not yet confirmed by Rik. **It has only run against our stand-in for eBay, never against eBay itself.** It stays hidden until `marketplaces.can_connect` is true for `ebay`.

- **Part of Unlimited** (Rik, Dec 30 2026). The rule is in `private.require_own_ebay`. Copying the words by hand stays free.
- **Which eBay API.** The REST Inventory API, with eBay's own field names from its published specs. The older Trading API is reported to be switched off in June 2027, and the newer listing API has no public description yet.
- **Connecting.** The person signs in on eBay's page and says yes. eBay comes back to `/ebay` on the website, which hands someone from the app on to the app. Only the person who began can finish it, within an hour. The key to their account is in Vault, and only the edge functions can read it. A connected AI cannot connect or disconnect an account.
- **What we add to their account:** rules for mailing, payment and returns, with names that start with STOR.IST. Their own rules are not changed.
- **Selling.** Fixed price, mailed within Canada for a price the person sets, or pickup, or both. No returns. They choose from the categories that eBay suggests and answer what eBay asks there. The words are filled in, and they read them first. Changing it sends the words again.
- **Sold.** `own-ebay-sync` looks every 5 minutes. A paid order marks the thing sold (`own_sales`), and the person gets a notice. No order, fee or payout of ours.
- **It comes off eBay** when it sells elsewhere, is deleted, given away or goes to our storage. Until that worked it shows as "We are taking it off".
- **In our shop and on eBay at once** is fine. When it sells in our shop it comes off eBay at once, before it is sent. If someone on eBay was just in time as well, the seller is told to sort it out with that buyer.
- **Disconnecting** gives the key back to eBay. What is for sale there stays there.
- **Account deletion notices.** eBay requires them before live keys work. `ebay-notices` checks eBay's signature and forgets the account.
- **To check in eBay's sandbox:** the mailing service `CA_StandardDelivery`, a pickup-only rule without mailing services, turning on the rules for a new seller (it can take a day), and sending photos. "See it on eBay" always opens ebay.ca, so that link does not work for sandbox listings.

Setting it up, sandbox first, then the same with the live keys:

1. Register at developer.ebay.com and make a sandbox keyset. It gives a client id and a client secret.
2. Under User Tokens, add a redirect (eBay calls its name the RuName). Accept address `https://stor.ist/ebay`, decline address `https://stor.ist/ebay?declined=1`, privacy policy address from the website.
3. Set the edge secrets `EBAY_API_URL` (`https://api.sandbox.ebay.com`), `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET`, `EBAY_RUNAME`, `EBAY_NOTICE_TOKEN` (32 to 80 letters, digits, `_` or `-`, made up by us) and `EBAY_NOTICE_URL` (the address of the `ebay-notices` function). Never in the repo.
4. For live keys: under Alerts and Notifications, give eBay the same notice address and token, and wait for its check. Live also needs `EBAY_API_URL` `https://api.ebay.com` and `EBAY_ALLOW_PRODUCTION=yes`.
5. Set `can_connect` to true for `ebay` in `marketplaces`, and connect one test seller.

## A bin to another level (December 2026)

Rik, Dec 30 2026: "Clicking move it should allow me to move a bin between shelves." Move it already offered other shelves, but not another level of the shelf the bin is on. Read as: the levels too. The rest here is how it was built, not yet confirmed by Rik.

- **Move it on a bin** first draws the shelf it is on, when that has levels. A tap on a free place puts it there.
- **Picking another shelf with levels** asks where on it. A shelf without levels takes it straight away, as before.
- **Only free places.** Bins do not swap; on a full shelf one has to go elsewhere first.
- **The other bins stay where they are drawn,** also those nobody placed: `place_own_bin` saves the whole shelf.
- **In the app only.** The website arranges a shelf on its map page, and a connected AI has `arrange_shelf`.

## New and Replace for a new label (December 2026)

Rik, Dec 30 2026: after scanning a new label, two buttons under the title. **New** asks what it is on: a floor, area, shelf, bin or anything else that can have a label. **Replace** picks from what is there already. The rest here is how it was built, not yet confirmed by Rik.

- **New** asks what kind, then where it is, then the name. Bin comes first in the list, as the most likely.
- **A large thing** is one of the kinds. It gets a name and a place there, and its photo on its own page after.
- **Replace also offers what has no label yet,** at the top, and that needs no question.
- **What has a label is asked about first,** because its old label stops working for good.
- **Not offered: things in a bin.** They are found by the label of the bin.
- **Back goes one step back.** On an iPhone, swiping back is off between the steps, as it would lose the label that was scanned.

## One camera in the tab bar (December 2026)

Rik, Dec 30 2026: the plus becomes a camera that opens a screen with a camera view. A label does what labels do; a photo of anything else is a new thing. Choosing photos from the phone is a small option above the camera. The rest here is how it was built, not yet confirmed by Rik.

- **A label is read by itself,** without a photo. One in use opens what it is on; a new one gets New and Replace. Back leads to the camera, and things on the list wait there.
- **Other codes are ignored,** such as on a box from a shop: they are only part of the picture.
- **The list stays above the camera** once something is on it, as Rik asked earlier that day. The camera is taller until then.
- **Adding something without a photo** stays, under the camera.
- **Who has no places of their own** gets the camera for labels, with the pickup under it: their photos cannot become things at home.

## The phone's own camera when adding things (December 2026)

Rik, Dec 30 2026: the page for adding things to a place opens the phone's camera instead of a camera in our screen, for the flash and the lenses. It has three buttons: choose photos from phone, open camera, and add item without a photo. The Camera tab stays as it is.

- **One photo each time.** The phone's camera hands over one and closes, so the buttons are there again under the list for the next thing.

## Clock and battery readable on iOS 27 (December 2026)

In Rik's screenshot of Dec 30 2026 the clock and battery were white on our light background. The apps already ask for dark ones in light mode, but iOS 27 ignores that for apps that set the status bar for the whole app, which is Expo's default. `UIViewControllerBasedStatusBarAppearance` in both `app.json` files makes iOS ask the screen instead. It is part of the native app, so it needs a new TestFlight build.

## Scan a label to move something (December 2026)

Rik, Dec 30 2026: when moving an item, add the option to scan a label. The rest here is how it was built, not yet confirmed by Rik.

- **First in the list of places,** on a thing's page and when moving several from My stuff. The label of any place it can go to works: a bin, shelf, spot, area, floor or address.
- **A scan moves it right away,** the same as a tap in the list, and the page says where it is now.
- **A label it cannot go to says why:** where it is now, too big for a bin, on a thing, or on nothing yet.
- **Things at home only.** What we store is moved by our team.

## A list of places to search on the website (December 2026)

Rik, Dec 30 2026: the list of places to move something to becomes one that can be searched, organized by what is in what, and alphabetical. The rest here is how it was built, not yet confirmed by Rik.

- **In both lists of places at home:** "To another place at home" for things, and "Move it to" for a place itself.
- **From A to Z on every level,** also floors, shelves and bins, with 2 before 10. My places keeps its own order: floors from the top down, areas before shelves.
- **What a found place is in shows with it,** so that two shelves with the same name can be told apart.
- **Finding a room finds what is in it, but finding a whole place does not.** Otherwise "Grace" would find everything in "Home - Rik, Sonja, and Grace".
- **A place it cannot go to is a heading,** when something inside it can be picked.

## The page of a thing on the website, as in the app (December 2026)

Rik, Dec 30 2026: the item page on the website gets the same capabilities and options as the one in the app. The rest here is how it was built, not yet confirmed by Rik.

- **New on the website:** choosing the main photo, a label of its own for a thing at home, the lowest price with our estimates in grey, deleting it, and "Suggest from the photo" without opening the form first.
- **Same order and headings:** tags, where it is, whose it is, about it, delete, and what should happen to it. What is coming home is first, as it asks for a time.
- **A label is scanned with the camera of the computer or phone, or typed.** The app only scans.
- **The details still open with a button and are saved with one.** The app saves while typing, which is less expected on a website.
- **"Take a photo" shows only on phones and tablets.** A computer has no camera to open that way.

## Shelf is called locker for customers (December 2026)

Rik, Dec 31 2026: change the name of Shelf to Locker. The rest here is how it was built, not yet confirmed by Rik.

- **Only the word customers read,** in the app, on the website and in what their own AI is told. In the code and the database the kind is still `shelf`, and `locker` there is what customers see as an area.
- **The back office and the staff app** first kept "shelf", because a locker was a room with shelves there. See the next section.
- **Names people gave stay,** also "Shelf 1" from before. A new one is filled in as "Locker 1".
- **Prices, bills and the storage agreement still say "on a shelf".** The agreement is what customers accepted, and a new version asks everyone to accept again.

## Room and locker for the team (December 2026)

Rik, Dec 31 2026: what the back office and the staff app called a locker is a room, and a shelf there is a locker, as it is for customers.

- **Words only.** The kinds in the code and the database are still `locker` (a room) and `shelf` (a locker). `TEAM_PLACE` in `packages/core` has the team's word for each kind: never print a kind itself. Older sections here use the old words.
- **Names people gave stay.** The seed's rooms are now "Room A" to "Room C".
- **"The collection shelf" is the collection locker** for the team and for customers, so that both use one name for it (not confirmed by Rik).
- **Prices, bills and the storage agreement** still say "on a shelf", for the reason above.

## Every list of places can be searched (December 2026)

Rik, Dec 31 2026: whenever someone is asked to choose a location, it is a searchable pick list. This is the rule for new screens too. The rest here is how it was built, not yet confirmed by Rik.

- **Website:** `PlacePicker` (`apps/web/src/components/place-picker.tsx`), never a `<select>`. Now also for the space a host offers, and in the back office for moving a thing, the floor of a room and someone's usual site.
- **Customer app:** `PlaceChoices` has the search box, wherever a place is picked. With one place to pick there is no box.
- **Each place is under what it is in, from A to Z,** in the app too. Its lists used to follow the map, with the top floor first.
- **Sites and floors keep the order they had,** as they are short lists in nothing else.
- **The staff app is unchanged.** Its lists of bins, lockers and spots could be searched already.

## Becoming a host (December 2026)

Rik, Dec 31 2026: customers can offer storage space at home to other people for a fee. Hosts set their own prices, stand on their own like hosts on Airbnb, and take in and label things themselves. Rent and the Unlimited plan are kept apart. This is step 1 of 6: applying, being checked and being approved. Nobody can book a space yet, and no money moves. The rest here is how it was built, not yet confirmed by Rik.

- **Off until it is switched on.** `settings.hosts_open` is off. Until then only customers an admin invites on their page can apply, so that a trial can start with a few people.
- **One area or locker for each host,** never a whole home, with at most 10 bins (`settings.host_max_bins`).
- **The place stays private.** The team still cannot see a customer's own places. The application has its own copy of the name, the address and what the host wrote.
- **Eight checks,** and a bank account: who they are, criminal record, right to use the space, licence and zoning, insurance, our visit, training, and anyone else with a key. An admin records each by hand; no checking service is connected yet.
- **No documents are kept.** A check is a result, a day, the last day it is good for, and a note the host can read.
- **A person decides.** Approving needs every check. Refusing needs a reason, the host reads it, and can ask for a second look. Every step is in the history with who did it.
- **A host stops by themselves the day after something runs out,** and gets an email a month before and when it happens. The state is worked out each time it is read, so no job has to run for it.
- **Another address, space or key holder** needs those checks again. After approval the host asks us to change them. Prices, times and room are always theirs to change.
- **Our own prices are the suggestion** a host starts with.
- **Withdrawing removes the address and who has a key.** The decisions stay, so an earlier refusal is seen when someone applies again. Deleting the account removes all of it.
- **Only admins** see applications, and opening one is in the access log. Staff and drivers do not.

## The host's work (December 2026)

Step 2 of 6: taking things in, labelling them and putting them away, opening times, helpers and the training. Nobody can book yet, and no money moves: an admin says who stores with a host. The rest here is how it was built, not yet confirmed by Rik.

- **Hosts work in the staff app,** with their own customer account. They see only their space: first names, bins, labels, photos and names of things. Never a value, a price, a bill, a last name or another place. Everything goes through `host_work()` and the `host_…` functions; they have no direct access to the tables.
- **The offered space is its own site** (`locations.hosted`) in a region "Hosts", made when the first person is added. The host's own place at home is a separate record and stays private. Nobody else can change a hosted space or move things in or out of it with the ordinary tools (`b_hosted`, `b_at_host`), until step 3 builds the handover.
- **Taking in is where, photo, name.** One scan: a bin of that person, or a new label for a new bin. Something too big for a bin gets its own label. Bins belong to one person, and the room the host gave is the limit.
- **It needs a signal.** Sending again never makes a second one, but nothing waits in a queue on the phone.
- **The training is five short pages.** Reading them opens the practice. The "Training" check for approval is still recorded by an admin, after taking in once with us there. The pages are our draft; the insurer and the lawyer may want other words.
- **A practice** is a stay that is cleared away when it ends. It also works before approval, so that it can be part of our visit. For real only when the host is approved and everything is in order.
- **A mistake can be taken back within an hour.** After that we do it.
- **Helpers** (at most 5) start when an admin recorded their ID and criminal record check with a last day, and they have their own account. They read the training too, and are out the day after the check ends.
- **No intake fee** is charged at a host yet: step 4 has the money.
- **A customer's own AI** can set opening times and add or remove helpers. It has no tool for taking in, because that needs someone there to scan and photograph.
- **Stopping as a host, or deleting the account,** is refused while people's things are there.

## Sold straight from home (December 2026)

Rik, Dec 31 2026: under "Sell it yourself" the STOR.IST shop comes first and the other sites below it. "A person should just be able to sell directly through our store without us doing any handling. They should be able to list it, set the price etc. and then ship it." The rest here is how it was built, not yet confirmed by Rik.

- **Same shop, two ways to get it.** What we store is collected from us. What is sold from home is sent by its owner, and its page, the list and the order page say so. `storefront_items.shipping_cents` tells them apart: null is collected.
- **In the shop at once.** We do not check it first, because we cannot see it. It needs a photo, a name, a category, a condition and a price. An admin sees all of these in Back office > Orders, and can take one out with a reason that its seller reads.
- **Its own words** (`home_listings`): notes and the lowest price stay private. All photos of the thing are public while it is for sale, and the form says so.
- **The seller sets the shipping price,** one for all of Canada. Shipping only within Canada, and no collecting at the seller's home, so nobody's address is given to a stranger before a sale.
- **Our fee is 10% of the price** (`settings.home_sale_fee_bps`), not of the shipping. Lowest price $10. The storage plan's 30% is for things we handle.
- **The buyer pays us, and the seller is paid when it has arrived:** when the buyer says so, or 14 days after it was sent if they say nothing. The money is then on the seller's balance, like any other sale.
- **Five days to send it.** A reminder comes the day before. After that the sale is cancelled and the buyer gets everything back.
- **Something is wrong:** the buyer says what on their order page. Nothing is paid until the seller gives the money back or an admin decides (**Pay the seller**, or **Cancel and refund**). There are no returns for a change of mind.
- **Refunds go through `home-refunds`,** every minute while there are any. Asking twice never refunds twice. If Stripe refuses, the order shows why.
- **The address** is for whoever can send the thing and for admins, and is forgotten 90 days after the sale is over. A connected AI gets a link to it, not the address.
- **The thing stays where it is** in My places until it is sent. Then it is sold, and leaves its place.
- **Not built:** questions from buyers about these things, shipping labels, and a rating of sellers.
- **For Rik, before real money:** the buyer terms and the seller terms need the lawyer (we are paid for someone else's thing), and an accountant should look at sales tax on these sales and at the yearly report on sellers to the CRA.

## Booking and handover at a host (December 2026)

Step 3 of 6: people find a host, ask, bring their things, and collect them. No money moves yet, and we tell people so. The rest here is how it was built, not yet confirmed by Rik.

- **Off until it is switched on.** `settings.host_booking_open` is off. Until then only customers an admin invites on their page can find a host.
- **What people read before a yes** is the host's first name, the part of town, a few words, the times and the prices. The address comes after the yes. The part of town cannot have numbers in it. What a host wrote in the application (`about`) stays between them and us; `intro` is what others read.
- **Asking:** how many bins and large things, what it is, up to 6 photos, a half hour in the next three weeks, and a yes to the rules (`hostRules`, with a version). The host answers within 3 days, or it ends by itself. The prices of that moment are kept with the visit. The rules, such as nothing worth more than $500, are our draft for the lawyer and the insurer.
- **A visit** (`host_visits`) is asked, booked, open, checking, then done. The host opens it with the 6 digit code on the other person's screen, so that both are there. Nothing can be taken in or handed back outside an open visit, except in a practice.
- **Seals.** Every bin that was opened is closed with a new numbered seal. At a collection they look at the old seal together first: a broken or different one stays on the record, and an admin sees it on the host's page. A seal number is used once.
- **Both say yes.** The one who stores checks the list, photos and seals on their own phone. With "Something is not right" it goes back to the host. Only their yes ends the visit, and the things change hands with it.
- **Notice:** 30 days from the one who stores, 60 from the host (`host_notice_renter_days`, `host_notice_host_days`). Either can take back their own.
- **Photos of what someone wants to bring** are in the private bucket `host-photos`, and are removed with the account.
- **An admin no longer adds someone "for real".** People book for themselves; an admin only adds a practice.
- **A customer's own AI** can find a host, ask, move or call off a visit, book a collection and give notice, and answer for a host. It never sees the code for the door, and cannot check a handover.

## Buyer terms between people (December 2026)

Rik, Dec 31 2026: most people keep their things at home and sell and send them from there, and most storage outside the home is with a host, who may handle things that are sold for the people they store for. The buyer terms said that we store and check everything. The new version is a draft for the lawyer.

- **The contract is between the buyer and the seller.** We run the shop, take the payment for the seller, hold it, and send refunds. A host is neither the seller nor our employee.
- **Three ways to get a thing:** its owner sends it, a host has it, or we store it. The page of the thing says which.
- **Nothing at a host can be sold yet.** `private.items_at_host` refuses it. The terms say that it is only offered where the page of a thing says so, so they are true before and after that is built.
- **Dates and amounts are not in the text.** It points to the order page, because they are settings.
- **Decided by Rik (Dec 31 2026), not yet checked by a lawyer:** the seller carries the risk until the thing reaches the buyer; the buyer does not pay to send back a thing that is not as described; buyers are 19 or older; we may give the seller's name to a buyer who needs it for a claim, when the law allows or requires it; no warranty beyond the description and photos, as far as the law allows; and if a host loses or damages a thing before the buyer has it, the buyer is refunded and the seller and the host settle it between them.
- **For the lawyer:** BC's rules for sales at a distance (changed Aug 1 2026) ask a business for its legal name and return policy before the sale, and a copy of the contract within 15 days. Are we a supplier under them when the seller is a private person? The order does not keep which version of the terms applied, and the order email has no copy.
- **For the accountant:** a marketplace may have to collect GST and PST on sales by people who are not registered. We add no tax now.
- **The brackets** for the business name and address stay until Rik has them.

## Paying a host (December 2026)

Step 4 of 6: the one who stores pays by card, and the host gets their part. Stripe test mode only. Rik decided our share, 20% of the rent, and that the host keeps all of what they ask for taking things in. The rest here is how it was built, not yet confirmed by Rik.

- **A card first.** Nobody can ask a host without one. Asking and the host's yes cost nothing.
- **The card is charged when both confirm what came in,** for what really came: the first month and the intake fees. The plan said at the host's yes, but then we would have to pay back for everything that stays at home. They see the amount before their yes.
- **Then each month on the same day, ahead,** for what is there at that moment, at the price of the visit it came with. A host's new prices count only for things that come later. What comes during a month pays for the days that are left of it.
- **A month that has begun is not paid back.** With a last day, the last payment is only for the days up to it.
- **Stripe splits the payment** (a destination charge): the host's part goes to the host's own account at once and never waits with us. Stripe's fee comes out of our share. Stripe pays it out to their bank on its own schedule.
- **A card that fails** is tried again after 3, 5 and 7 days (`payment_retry_days`), and at once when they change the card. Until it is paid they can collect, but not bring more. The host reads that it is not paid yet and that we are asking, never why.
- **Trouble with the host's account** is not the renter's: the payment waits a day and is tried again, and an admin sees it.
- **An admin** can pay back all or a part (the host's part comes back in proportion), try again, or let a payment go. When the bank gives a disputed payment back, the host's part comes back too.
- **Under 50 cents** is not charged, because Stripe cannot.
- **Our share is a setting** (Hosts, in Settings), kept with each payment, so a change counts from then on.
- **No tax on the rent yet:** the accountant has to say who charges it. This has to be answered before it opens for real.
- **An account cannot be deleted** while a payment to a host is open.

## One page for a thing, and one plus for photos (January 2027)

Rik, Dec 31 2026: in the app, one plus for adding a photo, which asks for the camera or the phone's photos, and no "Photos" heading. Under the photos came nine buttons that each opened a part of the page. Rik, Jan 1 2027: everything on one screen again, not as buttons. So the parts are back as they were before the buttons, in the same order, with the plus.

## A thing's page as a list (January 2027)

Rik, Jan 1 2027, from three mockups: "Photo, place, then a simple list". Everything stays on one page. App only; the website's page is as it was. The rest here is how it was built, not yet confirmed by Rik.

- **First the photo, the name and the place.** The photos are small over the large one, with the plus under them. The box with the place has what can be done about it: Move, Choose a place, or for what we store Bring it home and Sell it. Those replace "What should happen to it?".
- **What it is, line by line.** An empty line says "Add". Tapping a line opens it right there, one at a time, and it saves by itself. Brand and model share a line.
- **Three prices in a row:** Buy it new, Ask for it, Lowest. Our own guess is grey until they type theirs.
- **Taking something off sale asks first,** now that it is one tap.
- **What was found when we checked it for the shop** can be read on the page, but not changed.
- **"Suggest from the photo"** is called "Fill this in from the photo".
- **Move is below the words that say where it is,** with its arrow, as on a place's page (Rik, Jan 1 2027; it was at the right, where a long name had no room).

## Places that look like a thing's page (January 2027)

Rik, Jan 1 2027, from three mockups: version A, "Like the new item page", for My places, areas, lockers and bins. App only; the website's pages are as they were. The rest here is how it was built, not yet confirmed by Rik.

- **One page for each place:** its photo, its name, where it is, what is in it, and then what it is, line by line. The settings icon and its page of buttons are gone. Size, label, area or floor, which floor, who sees it and whose it is are lines that open right there. Remove it is the last line, and still asks first.
- **Without a photo of its own** a place shows up to three of the things in it, and up to four in a list. A locker has an icon in a list.
- **Map and Move** are in the box that says where it is, next to each other below the words (Rik, Jan 1 2027; they were at the right, where a long name had no room), each with its icon. A place with something in it opens its own map. Anything else is pointed out on the map of what it is in.
- **My places** lists each whole place with its floors and areas. Overview, Full list and Map are gone, and so are the text about labels and the two buttons under the list: Add and Labels at the top do that. Add a place still shows when there is none yet.
- **No message about a missing label** on a place's page: the line says "Add". Bins without one are still marked in lists and on To do.

## Trust between hosts and renters (January 2027)

Step 5 of 6: surprise checks, telling us what went wrong, reviews, reports, blocking, and getting everything out at once. The steps for the team are in `docs/host-trouble.md`. **Decided by Rik:** claims are only recorded for now. Claims and evidence are kept and an admin closes them, but no money moves in the app until the insurer answers. The rest here is how it was built, not yet confirmed by Rik.

- **Surprise checks** come about every 30 days per host (the day is drawn, and never shown to the host), between 9 am and 6 pm where they are. Up to 3 bins, 24 hours to answer. A missed or wrong check means nothing new can come in until an admin ends the pause. The numbers are settings.
- **A claim** can be opened until 14 days after everything was collected, with photos, and both sides read each other. The host never sees the amount asked for, and no value. Only the host handles claims, not helpers.
- **Reviews** are 1 to 5 stars and a few words. The other one reads it once both wrote one, or after 14 days. Practices have none. An admin can hide one, with the reason kept.
- **Reports and blocking** are private: the other one is not told. Blocking stops new bookings between the two, and what is stored can still be collected.
- **A move-out** gives people 7 days unless an admin picks another day. What they cannot collect, we do, and storing it with us costs nothing for now.
- **Claims and their photos stay** after an account is deleted. For the lawyer: how long may and must we keep them?
- **The rules are version 3** with two new lines, on surprise checks and on telling us in time. Those and the new training line are drafts.

## First things at home (January 2027)

From the UX review of Jan 1 2027: someone new added their things and "Home", and then had nowhere to put them. Rik said yes to fixing it. The rest here is how it was built, not yet confirmed by Rik.

- **A label is optional at home.** This replaces the rule that a bin takes nothing until it has one. A bin or spot without a label still shows on To do, as a reminder. In our own storage nothing changes: a bin there needs its label.
- **An area or a floor counts as a place.** To do lists only what is in no place, or straight in a whole place such as "Home". Before, it also listed what was loose in an area.
- **Where things go** also offers areas and floors, and making a new area, locker, bin or floor on the way. What is made there gets the things at once.
- **After adding,** the app says what was saved and where.

## Adding things on the website (January 2027)

Rik: "People should be able to add things on the website." Until now only the app could. How it was built, not yet confirmed by Rik:

- **The same steps as in the app:** a photo of each thing or only its name, then where they go. Names fill in from the photos once they said yes to AI.
- **Someone without a place** makes "Home" in the same step. Others pick a place, or make a new one there and then.
- **All on one list go to one place.** After saving, that place stays chosen for the next ones.
- **No label scanning on the website:** things go in a bin by its name.

## Storage and selling open later (January 2027)

- **Two settings, `storage_open` and `selling_open`**, in the back office under Settings, "Open to everyone". Both start on, so nothing changes until an admin switches one off. Off hides it: the menu, the pages, the buttons, the choices on a thing, and the tools of a customer's own AI. Nothing is removed, and the database still takes what it took before.
- **Early access is per customer** (`profiles.early_access`), on the customer's page. Everyone who had an account when this came in has it. With it, all shows, and they can apply to be a host.
- **Who uses it already keeps it.** `my_openings()` answers for the person who asks: it is open, they have early access, or they (or a team they are on) have things, trips, sales or bills there. So a switch never hides someone's things or what they owe.
- **Bills show with either**, and always to who has one.
- **What is at home is not storage with us.** It counts as "Stored" in the groups on My stuff, so that group is left out until storage is open.
- **The public website is unchanged**: the home page, prices and the shop still tell about all of it.

## Several things out of a place at once (January 2027)

Rik, Jan 1 2027, about the page of a bin: "I would like to be able to multi select items and move them as a group from this screen". App only. The rest here is how it was built, not yet confirmed by Rik.

- **Select** is next to "What is in it", on every place with two or more things straight in it. Cancel, how many, Select all and Move stay at the bottom while scrolling.
- **Move opens the same sheet as on My stuff:** scan a label, pick a place, or put them on the pickup list. All of them move, or none.
- **Only things are chosen.** Places inside are left out of the list meanwhile: each has a Move of its own.
- **Delete, Tag and Change ownership** for several at once stay on My stuff.

## My stuff is one list of everyone's things (January 2027)

Rik, Jan 1 2027: "The default list should be all products (belonging to the current user, the team, and each team members). Then remove the Mine, Rik, Sonja and Grace button, since the filters give the ability to filter by person." App and website. This replaces the choice between lists on My stuff, and the rule that "Mine" shows only one's own things. The rest here is how it was built, not yet confirmed by Rik.

- **Nobody sees more than before.** The list adds up what each list had: their own things, the team's, what is in its shared spaces, and what someone shares with them. Things a member keeps in a private place still show to others only once that member shares them.
- **The title is "Our stuff"** for anyone on a team or with something shared, and "My stuff" for everyone else.
- **Whose a thing is** shows under its name when it is not the team's. On no team, or on several, it shows when it is not their own.
- **Places, adding and Transfer keep the buttons:** they are about one home or one account at a time.
- **Check these and deliveries** are about one account. The line on top is for the first account with something to do, their own first.
- **"Clear all" in the app's filters** clears them and closes the filters at once (Rik, Jan 1 2027).

## Value on Money, and an inventory for insurance (January 2027)

Rik asked for the value of what people have on Money, by replacement cost and by resale value, and a page where they download their inventory for an insurance claim. The rest here is how it was built, not yet confirmed by Rik.

- **The resale value is the "Estimated value" of My stuff**: the owner's own asking price, or else the estimate. Both totals say how many things have none yet, and leave out what is sold or gone.
- **It counts everything on My stuff**, also what the team has and others share, because a household claims together. The inventory can be narrowed to one person or team, and to what is at home or with us.
- **Two files:** a PDF with a photo of each thing, by place, and a spreadsheet (CSV). Both are made on the phone or in the browser, not on our server: with many photos the PDF is larger than it may send back.
- **On an iPhone the file goes to the share sheet**, to save, mail or print. On Android the app sends people to the website, as its share sheet takes no file without another native module.
- **The page and the PDF say that the values are estimates, many of them by AI, and not an appraisal.** "On the list since" is when it was added to STOR.IST.
- **Money is hidden for those without storage and selling** once those are closed to everyone, and the link with it. The page itself, `/insurance`, still works.

## Serial numbers, receipts and purchase dates (January 2027)

Rik, Jan 2 2027, after being told that insurers often ask for these: "Yes. Add the other details for insurance". The rest here is how it was built, not yet confirmed by Rik.

- **They are on the page of each thing**, in the app and on the website, and in both files for the insurer. In the PDF each receipt has a page at the end, and the thing says its number.
- **Our team does not see them.** They are in tables of their own (`item_insurance`, `item_receipts`) and a private bucket (`receipts`), for the owner and whoever they share the thing with. A receipt can have an address and part of a card number on it. Hosts do not see them either.
- **The purchase date is as precise as someone knows:** a year, a month or a day. It is typed in words, and "06/07/2021" is asked again, because it is two different days.
- **Receipts are pictures, or a PDF on the website,** up to 10 for a thing. A locked PDF is refused when it is added, because it could not go in the list. Adding a PDF in the app needs another native module.
- **A removed receipt is really gone,** unlike a thing, and all of them go with the account.
- **A thing that is given to someone else takes them along.**
- **A customer's own AI** can read and change the serial number and date, and sees how many receipts there are, not what is on them.
