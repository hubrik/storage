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
