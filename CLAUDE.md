# STOR.IST

Storage and resale pilot for Nelson, BC. The full plan is `docs/build-plan.md`; choices made during the build are in `docs/decisions.md`.

**Current phase:** Phase 8 (Pilot hardening): built, awaiting review and the real-household dry run (`docs/pilot-dry-run.md`).

## Commands

Run from the repo root.

| Command                                       | What it does                                                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm bootstrap`                              | Fresh clone to running: install, start local Supabase, reset and seed the DB, write `.env.local` files, generate types          |
| `pnpm db:start` / `pnpm db:stop`              | Start or stop the local Supabase stack (ports 553xx)                                                                            |
| `pnpm db:reset`                               | Re-run all migrations and `supabase/seed.sql`                                                                                   |
| `pnpm db:test`                                | pgTAP tests in `supabase/tests`                                                                                                 |
| `pnpm db:restore-check [dump]`                | Dump (or take a dump file), restore into a scratch DB on the local stack, compare row counts                                    |
| `scripts/backup.sh`                           | Off-site copy of a hosted project: database and photos (`docs/production.md`)                                                   |
| `node scripts/preflight.mjs`                  | Checks a hosted environment from the outside, read only, before going live                                                      |
| `pnpm gen:types`                              | Regenerate `packages/api/src/database.types.ts`; run after every migration                                                      |
| `pnpm env:local`                              | Write `apps/*/.env.local` from the running local stack                                                                          |
| `pnpm lint` / `pnpm typecheck` / `pnpm test`  | Across every workspace, through Turborepo                                                                                       |
| `pnpm format`                                 | Prettier                                                                                                                        |
| `pnpm --filter @storage/web dev`              | Back office at http://localhost:3000/admin, shop at /shop                                                                       |
| `pnpm --filter @storage/web test:e2e`         | Playwright end-to-end tests (needs the local stack)                                                                             |
| `pnpm --filter @storage/api test:integration` | Edge functions and the offline queue against the local stack                                                                    |
| `pnpm --filter @storage/staff test:e2e`       | Staff app in a browser with a fake camera showing real labels: intake, and a driver's pickup (needs the local stack and ffmpeg) |
| `pnpm --filter @storage/customer dev`         | Customer app (Expo)                                                                                                             |
| `pnpm --filter @storage/customer test:e2e`    | Customer app web build: actions, plus axe contrast and touch-target checks (needs the local stack)                              |
| `pnpm fn:restart`                             | Restart the local edge runtime after changing a function (it does not always reload)                                            |
| `pnpm --filter @storage/staff dev`            | Staff app (Expo)                                                                                                                |

The Supabase CLI is pinned as a dev dependency (`pnpm exec supabase …`); its config is `supabase/config.jsonc` (CLI 3 format).

Local URLs: Studio http://127.0.0.1:55323, Mailpit (sign-in codes, and order emails from `send-emails`) http://127.0.0.1:55324. The shop is at http://localhost:3000/shop.
Staging: Supabase project `storage-staging` (`klsgitfddgurpihydyke`, ca-central-1) in the "rik's projects" organization; see `docs/decisions.md`.
Stripe: test mode only. Locally the edge functions call a stand-in for the Stripe API on port 55398 (run by the API integration tests); keys and the stand-in URL are in `supabase/config.jsonc`. Never put a live key anywhere.
eBay: sandbox only. Locally `sync-listings` calls a stand-in for eBay's Sell APIs on port 55397 (run by the API integration tests); setup steps for the real sandbox are in `docs/decisions.md` (Phase 7). The functions refuse eBay's production API unless `EBAY_ALLOW_PRODUCTION=yes`.
A customer's own eBay: functions `own-ebay`, `own-ebay-sync` and `ebay-notices`, hidden until `marketplaces.can_connect` is true; setup is in `docs/decisions.md` (A customer's own eBay account).
Apple: the iPhone app sells the Unlimited plan (`expo-iap`, `plan-store.ios.ts`). Locally `apple-plan` and `apple-webhook` call a stand-in for Apple's server API on port 55395 (run by the API integration tests). Never commit a real In-App Purchase key.
Sentry: off unless `NEXT_PUBLIC_SENTRY_DSN`, `EXPO_PUBLIC_SENTRY_DSN` or the `SENTRY_DSN` edge secret is set. Edge functions start with `serve(name, handler)` from `_shared/sentry.ts`, not `Deno.serve`.
Production: not set up yet; steps and backups are in `docs/production.md`.
App store builds: `eas.json` in each Expo app (development, preview, testflight, production profiles). Once set up, a merge to `main` reaches the website and testers' iPhones by itself (`docs/phone-apps.md`), so apply its migrations to staging first. Staff guide: `docs/staff-guide.md`.
Seeded users (all `@storage.test`): `admin`, `staff`, `driver`, `maya`, `jordan`. Sign in with the emailed code; scripts can use the password `password123`. The seed also books Jordan a pickup on the next pickup day and opens collection times over the next week.

## Layout

- `apps/customer`, `apps/staff`: Expo + Expo Router. Routes in `src/app`, other code in `src/lib` and `src/components`.
- `apps/customer/targets/watch`: the Apple Watch app, in Swift, inside the iPhone app (`docs/watch-app.md`).
- `apps/web`: Next.js App Router. `/admin` is the back office, `/` the home page, `/shop` the shop. Session refresh is in `src/proxy.ts` (Next 16 renamed middleware to proxy).
- `packages/core`: types, status rules, money and pricing maths, zod schemas. No framework code.
- `packages/api`: typed Supabase client and query functions; generated `database.types.ts`.
- `packages/ui`: design tokens from the customer mockup.
- `supabase/`: migrations, seed, pgTAP tests, email templates, edge functions (`functions/`, shared code in `functions/_shared`).

## Conventions

- Postgres owns the truth. Status changes, scans, billing and listing sync run in database or edge functions; apps call one RPC per action.
- Every custody change writes a scan event in the same transaction.
- Every schema change is a new file in `supabase/migrations`, with RLS policies and pgTAP tests in the same change. Never edit the DB by hand. Regenerate types after.
- A person signs in with `profiles.email`; confirmed extra emails are in `profile_emails`. Email people by inserting into `emails` for the main one: a trigger makes the copies.
- Staff and drivers see and change only their sites (`site_members`). A new staff table, policy or function uses `private.my_sites()` and friends or `private.check_site()`, and goes in `43_site_access.test.sql`.
- A customer's own places are `locations` with an `owner_id`, and the things there have `items.in_own_place`. The team, admins too, never sees or changes them (restrictive policies, `private.refuse_team`). Their functions start with `private.require_plan_editor` or end in `_own_place`, `_own_thing`; screens are `places/` in the customer app and `/places` on the website.
- A thing sold from home (`home_listings`, `home_sales`, `packages/api/src/home-sales.ts`) is in our shop but never with us: its owner sends it, and they are paid once it arrived. `storefront_items.shipping_cents` is null for what we store.
- A host (a customer who stores other people's things) and their helpers work in the staff app (`host/`), only through `host_work()` and the `host_…` functions. A space at a host is `locations.hosted`: nothing else may change it or move things there (`private.host_working()`), and a host never sees a value, bill, last name or other place.
- Things go in and out at a host only in an open visit (`host_visits`), or a practice: the host opens it with the other person's code, closes each bin with a numbered seal, and the other person confirms it. Wording for both sides is in `packages/core/src/host-booking.ts`.
- Paying a host is `host_charges`: made in the database when both confirm what came in and each month after, charged by `charge-hosts` as one Stripe payment that sends the host's part to the host's own account. Only `charge-hosts`, `refund-host` and `stripe-webhook` say what was paid. Our share is `settings.host_share_bps`. A host sees only that something is not paid, never why. Wording is in `packages/core/src/host-money.ts`.
- Trust at a host (`host_spot_checks`, `host_claims`, `host_reviews`, `host_reports`, `host_blocks`, `host_move_outs`): nobody reads the tables, only `my_host_trust()` and, for admins, `host_trust()`. A claim never moves money, and a host never sees what someone asks for. Each has a practice that changes nothing real. Wording is in `packages/core/src/host-trust.ts`, the team's steps in `docs/host-trouble.md`.
- `shared` on `locations` and `items` means it belongs to the holder's team; `owner_id` still pays and gets sale money. A thing's owner is apart from its place: a move never changes it, only `give_thing` does, and `private.fits_place` says where it may be. My stuff shows all things someone can see in one list (`listAllStuff`), narrowed by "Whose it is" in the filters. Places, adding and Transfer show one inventory at a time (`inventories` in `packages/api/src/teams.ts`): "Mine", a team's, or someone's own.
- How a customer's things are worded, filtered and searched is shared by the app and the website (`/stuff`): `packages/api/src/my-stuff.ts` and `packages/core/src/stuff-search.ts`. The same goes for bills and payouts (`/money`): `packages/api/src/my-money.ts`.
- A customer's own AI (`/mcp` on the website) does what the customer can do, with tools in `apps/web/src/lib/ai`. A new customer action needs a tool there; one that costs money or cannot be undone gets an `ask`. Edge functions tell an AI by `caller.viaAi`.
- RLS helper functions go in the `private` schema (not exposed by the API).
- Money is integer cents (CAD). Prices and rules come from the `settings` table, never from constants.
- TypeScript strict, no `any`, zod at every boundary. Screens stay thin.
- Choosing a place is always a searchable list with each under what it is in: `PlacePicker` on the website, `PlaceChoices` in the customer app. Never a plain `<select>` or radio buttons.
- A kind of place is worded with `PLACE_KIND` for customers and `TEAM_PLACE` for the team, never printed as it is: a `shelf` is a "locker" to both, and a `locker` is an "area" to customers and a "room" to the team.
- Customer-facing copy: plain language, no "SKU" or "ledger".
- Phone apps have a light and a dark mode: colours come from `useColors()` and `themedStyles()` in `src/lib/theme.tsx`, never straight from `packages/ui`. Give every `Text` a colour.
- Staff app: large touch targets (64px), one action per screen, sound and haptics on every scan.
- Read the versioned docs before using Expo, Next.js, Supabase or Stripe APIs: `apps/*/AGENTS.md` point to them.
- One phase per branch and PR; list the phase checks in the PR description.
- Never touch a production project, live Stripe keys or a real eBay account without asking.
