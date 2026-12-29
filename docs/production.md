# Going live: production setup and backups

How to set up the production system, in order. Nothing here has been done yet. Production is separate from staging: its own database, website address, Stripe mode and app builds.

Work through it once the dry run on staging (`docs/pilot-dry-run.md`) has passed. Steps marked **You** need your accounts, a payment or a lawyer.

## What it costs

| What          | Plan                                      | About (USD)       |
| ------------- | ----------------------------------------- | ----------------- |
| Supabase      | Pro, with staging as a second project     | $35 a month       |
| Finer backups | Point-in-time recovery, 7 days (optional) | $100 a month more |
| Website       | Vercel Pro, one person                    | $20 a month       |
| Suggestions   | Claude API, only if you turn them on      | a few cents each  |

Prices were checked on December 22, 2026. The free Supabase plan is not enough: it has no backups and pauses after a week without use. Start with daily backups. Add point-in-time recovery when losing up to a day of scans and sales would hurt.

## 1. Before anything else (You)

- [ ] A lawyer has checked the app and plan terms, the storage agreement and the privacy policy. The liability limit is filled in, with your insurer. See `docs/decisions.md`.
- [ ] The business is registered. Stripe asks for it before it turns on live payments.
- [ ] The GitHub repository is private (**Settings → General → Danger Zone → Change visibility**). It is public now.
- [ ] You have a domain for the website and for email.

## 2. Database

- [ ] **You:** upgrade the Supabase organization to Pro and create the project `storage-production`, in Canada (`ca-central-1`). Save the database password in a password manager.
- [ ] Apply the migrations: `pnpm exec supabase db push --remote=<production-ref> --skip-vault`. Do not load the seed data.
- [ ] **Never push `supabase/config.jsonc` or its secrets to production.** Its values are for a laptop.
- [ ] Vault secrets `project_url` and `service_key`, so the scheduled jobs run.
- [ ] Sign-in settings, the same as staging:
  - your own email sender (Resend);
  - the **Magic link** and **Confirm signup** templates show the code (`{{ .Token }}`);
  - the code is 6 digits;
  - **Multi-Factor → TOTP (App Authenticator)** is enabled, for the team's second sign-in step;
  - the site address is the real website;
  - **OAuth Server** is enabled, with the authorization path `/connect` and **dynamic client registration** allowed, so customers can connect their own AI. The signing key has to be an asymmetric one (**JWT Keys**), which new projects have.
- [ ] Deploy every edge function: `pnpm exec supabase functions deploy --project-ref <production-ref> --no-verify-jwt`. The functions check the caller themselves.
- [ ] Your own sign-in: sign in once, then set your profile's role to `admin` in the SQL editor. Everyone else gets a role in the back office. Then set up your second sign-in step, under your name in the menu, and turn it on for everyone in **Settings → Signing in**.

### Secrets for the edge functions

Type these in Supabase (**Edge Functions → Secrets**). Never put them in the repository or in a chat.

| Secret                                                            | Value                                                        |
| ----------------------------------------------------------------- | ------------------------------------------------------------ |
| `SITE_URL`                                                        | the website, with https                                      |
| `PUBLIC_SUPABASE_URL`                                             | the production project's address                             |
| `EMAIL_API_URL`                                                   | `https://api.resend.com/emails`                              |
| `RESEND_API_KEY`, `EMAIL_FROM`                                    | from Resend, for a domain it has verified                    |
| `APPLE_IAP_KEY_ID`, `APPLE_IAP_ISSUER_ID`, `APPLE_IAP_KEY`        | see step 3                                                   |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_ALLOW_LIVE` | see step 3                                                   |
| `SENTRY_DSN`                                                      | from Sentry                                                  |
| `ANTHROPIC_API_KEY`                                               | for suggestions and pickup lists                             |
| `EBAY_…`, `EBAY_ALLOW_PRODUCTION`                                 | only once eBay is set up for real; leave eBay off until then |

Do not set `STRIPE_API_URL`, `ANTHROPIC_API_URL` or `EXPO_PUSH_URL`. They point at stand-ins for tests.

## 3. Payments (You)

- [ ] Finish Stripe's live account and turn on Connect, for payouts to customers.
- [ ] Create a live restricted or secret key, and set `STRIPE_ALLOW_LIVE` to `yes`. The app refuses live keys without it.
- [ ] Add a webhook to `https://<production-ref>.supabase.co/functions/v1/stripe-webhook` with these events:
  - `checkout.session.completed`
  - `checkout.session.async_payment_succeeded`
  - `payment_intent.succeeded`
  - `payment_intent.payment_failed`
  - `refund.created`
  - `charge.dispute.created`
  - `charge.dispute.updated`
  - `charge.dispute.closed`
  - `charge.dispute.funds_withdrawn`
  - `charge.dispute.funds_reinstated`
  - `customer.subscription.created`
  - `customer.subscription.updated`
  - `customer.subscription.deleted`
  - `invoice.paid`
- [ ] In Stripe, under Billing, Subscriptions and emails: when all retries of a failed payment fail, **cancel the subscription**. Then the Unlimited plan ends, and the customer can start it again.
- [ ] Ask your accountant about tax. **Tax on storage** is a setting. **Tax on sales** is saved but not charged yet. No tax is added to the **Unlimited plan** either.

The plan in the iPhone app, in [App Store Connect](https://appstoreconnect.apple.com). Real purchases and those from TestFlight go to different servers of Apple; the functions ask both.

- [ ] **You:** the Paid Apps Agreement is active, and you are in the Small Business Program.
- [ ] **You:** under Subscriptions, a group `Unlimited` with a monthly plan. Product ID: `ist.stor.customer.unlimited.monthly`. Set its price, and the countries it is sold in. Send it for review together with a new version of the app.
- [ ] **You:** a Billing Grace Period of 16 days, for all renewals.
- [ ] **You:** under Users and Access, Integrations, In-App Purchase: a key. Put `APPLE_IAP_KEY_ID`, `APPLE_IAP_ISSUER_ID` and `APPLE_IAP_KEY` (all of the .p8 file) in the secrets of the Supabase project.
- [ ] Under App Information, App Store Server Notifications: `https://<production-ref>.supabase.co/functions/v1/apple-webhook`, **version 2**. The Sandbox URL is the same address on staging.
- [ ] The app's description in the App Store links to the privacy policy and to [Apple's terms of use](https://www.apple.com/legal/internet-services/itunes/dev/stdeula/). Apple asks for both when an app sells a subscription.

The account for Apple's reviewers. They cannot open our emails, so `review@stor.ist` has a fixed code instead of an emailed one.

- [ ] **You:** in the Supabase project, Authentication, Users, **Add user**, **Create new user**: email `review@stor.ist`, the six digits as the password, and **Auto Confirm User** on. The digits are the code. Keep them out of the repo.
- [ ] Fill it with sample things: `REVIEW_CODE=<the six digits> node scripts/review-account.mjs <supabase-url> <publishable-key>`.
- [ ] **You:** in App Store Connect, App Review Information: the email as the user name, the digits as the password.
- [ ] Before each new version goes to Apple, run the script again. A reviewer may have deleted the account to try that: then make the user again first. When no version is waiting for review, the user can be deleted.

## 4. Website

- [ ] **You:** a Vercel project on the Pro plan, with `apps/web` as its root and your domain.
- [ ] Variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SENTRY_DSN`, and `NEXT_PUBLIC_SENTRY_ENVIRONMENT` set to `production`.
- [ ] Leave `NEXT_PUBLIC_TEST_SITE` out. It is for staging, and hides the site from search engines.
- [ ] Preview websites use staging, never production.
- [ ] Open a collection time for 10:00 and check that it still says 10:00. Older Node versions have old time zone data for BC and save it an hour late.

## 5. Phone apps

- [ ] **The `production` settings on Expo point at staging now.** Change `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` there, for both apps, before the first store build.
- [ ] **You:** an Apple developer account and a Google Play account.
- [ ] Build and submit: `eas build --profile production`, then `eas submit`.
- [ ] Give both stores the privacy policy (`/privacy`) and the account deletion page (`/delete-account`).
- [ ] Small fixes can go straight to phones once the `production` profile has its own `channel`. It has none yet, and must never share `testflight`, which uses staging.

## 6. Settings in the back office

- [ ] **Agreement:** publish the lawyer's text of both documents, with "draft" turned off.
- [ ] **Settings:** who sells the plan (legal name, address, phone, email), prices, selling fee, lowest price, return window, saved card, email for privacy questions.
- [ ] **Locations:** each site's real address, city, phone, email, time zone and pickup days. A site opens to customers once it has a time zone. Then bins, shelves and labels.
- [ ] Collection times for the first weeks.

## 7. Check it from the outside

```
node scripts/preflight.mjs https://<production-ref>.supabase.co <publishable-key> https://<website>
```

It uses only the public key and changes nothing. It checks the agreement, the plan terms and the privacy policy, that the seller of the plan is named, that there are no test users, that every edge function is there, and that the public pages open. It cannot see secrets, Stripe or the store builds.

Then do one real round yourself with a real card: a small sale, a refund, and a payout.

## Backups

Supabase Pro backs up the database every day and keeps 7 days. Two things are missing from that:

- **Photos are not in it.** If photos are deleted, a database backup does not bring them back.
- **It is deleted with the project**, and it is all in one account.

So keep a copy somewhere else, every week at least:

```
BACKUP_DB_URL='<session pooler connection string>' BACKUP_DIR=/Volumes/Backup/storage scripts/backup.sh
```

It copies the whole database and every photo, and deletes copies older than 30 days. It needs `pg_dump` 17 or newer, and `rclone` with a remote called `storage-prod`:

```
[storage-prod]
type = s3
provider = Other
access_key_id = <Supabase → Storage → S3 → Access keys>
secret_access_key = <same place>
endpoint = https://<production-ref>.supabase.co/storage/v1/s3
region = ca-central-1
```

- The copy holds names, addresses and photos of people's things. Keep it on an encrypted disk, never in this repository.
- If it stops because more than 200 photos would be removed, find out why before running it again.

### Test that a backup restores

Once before the pilot, then every three months: `pnpm db:restore-check <file>` with the newest file. It restores into a scratch database on your computer and checks that everything is there.

A copy does not hold settings of database roles. After restoring into a new project, run `alter role authenticator set pgrst.db_pre_request = 'private.check_request'; notify pgrst, 'reload config';` in the SQL editor. Without it, the plan and disconnecting are not checked for customers' own AIs.

### If something goes wrong

| What happened                   | What to do                                                                                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Someone changed or deleted data | Stop using the apps. In Supabase, **Database → Backups**, restore the day before. The system is down while it runs, and everything since that backup is lost. |
| Photos are missing              | `rclone copy <backup>/photos/item-photos storage-prod:item-photos --ignore-times`. Do the same for `listing-photos` and `place-photos`.                       |
| The whole project is gone       | Create a new project, restore the newest `.dump` with `pg_restore`, copy the photos back, then redo the secrets and settings from this page.                  |

After any restore, compare Stripe's payments and refunds since the backup with **Back office → Orders** and **Billing**. Stripe remembers payments that the restored database does not.
