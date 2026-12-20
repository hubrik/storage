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
