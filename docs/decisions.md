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
- **"Staff see their site."** The pilot has one site, so staff and admins currently see all operational data. Site scoping can be added with a `site_id` on profiles when there is a second site.
- **Sign-in.** Customers sign in with an email one-time code and may self-register. The staff app and the back office use `shouldCreateUser: false`, so only invited people can sign in there. The local email template shows the 6-digit code.
- **Next.js `cacheComponents` is off.** The scaffold turns it on by default; the back office reads auth cookies on every request, so it is left off until the storefront phase, when cached public pages are worth it.
- **Bundle identifiers** `ai.storage.customer` and `ai.storage.staff` are placeholders until the domain and developer accounts are settled (open decision, Phase 0 for the domain, Phase 8 for stores).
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
- **Photo records** always record the signed-in user as the uploader, must point into the item's folder, and staff can add only intake or listing photos.
- **Drivers no longer read the location tree.** Phase 4 gives them their pickups only.
- **A retired item label no longer opens the owner's item.**
- The `inventory` view is select-only for clients.

Accepted for the pilot, not changed:

- Staff see every site's data. The plan says "their site", but there is one site. Add a site scope before a second site opens.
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

- **Pickup day is a setting.** `settings.pickup_weekday` (0 = Sunday … 6 = Saturday; Saturday by default) and `settings.pickup_notice_days` (book at least a day ahead). The app offers the next four pickup days. One open pickup per customer at a time; a customer with more to send cancels and rebooks, or the driver adds things at the door.
- **Booking a pickup creates the items** as `expected`, with ids chosen on the phone, so sending it twice changes nothing. The customer can add photos (`customer_pre`) once booked. Cancelling a pickup leaves its things `expected` ("Awaiting pickup"), because the status table has no way back from `expected`; they can go on the next pickup.
- **At the door** the driver puts a new label on each thing, scans it and takes a verification photo (`door_scan`, photo kind `door_verification`). That binds the label and moves the thing to `in_transit`. A thing the customer forgot to list is added at the door with a name and size. The customer then confirms the count on the driver's phone (`sign_off_pickup`): the count must equal the things scanned, and anything not scanned stays "Awaiting pickup". Door scans, photos and sign-off go through the staff app's offline queue, in that order. Drivers see only the pickups given to them, and the things, photos and customer names on those.
- **Labels can be typed.** Every scanner in the staff app has "Type the code instead", for torn or wet labels. The binding logic moved to `private.bind_label_internal` so a driver's door scan can bind without the staff check; `bind_label` keeps it.
- **Only a scan into a bin or spot stores a thing.** `receive_item` (bin or spot label, then the thing's label) is the only way from `in_transit` to `stored`; it reuses `move_item`, so rentals open as at intake. Sign-off does not store anything.
- **Collection windows** are set by admins in the back office, with a number of bookings each (a household is one booking, whatever it collects). Customers pick a window when they tap Bring it home; that books it and moves the things to "Coming home" in one step. A thing already coming home (from Phase 3) can book a time from its screen. Buyers' bookings arrive with orders in Phase 6 (`collection_bookings.order_id`, foreign key added then). Cancelling a booking leaves things "Coming home" so another time can be booked.
- **The pick list** (`pick_list(date)`) is every thing on a booking whose window starts that day at the unit, sorted by locker, shelf and bin or spot; the staff app and the back office both group it that way. Pulling a thing (`pull_item`) moves it to the collection shelf and marks it ready (the "ready to collect" notification follows). A small thing that shares its bin's label gets its own label as it leaves the bin.
- **Handover needs a booking.** `hand_over` refuses anything without an active booking (hint `not_booked`, shown as "Not booked. Do not hand this over."). The owner's ready thing becomes `returned`; a buyer's sold thing becomes `handed_over` once orders exist. The label is retired, and the booking is completed when everything on it has gone.
- **Not yet:** a rental does not end when its bin empties. Billing (Phase 5) decides when a bin stops being charged.
