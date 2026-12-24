# Phone apps without a laptop

Expo builds both apps in its cloud and Apple's TestFlight installs them. They use staging and Stripe test cards (the `testflight` profile in each `eas.json`, with Expo's `preview` variables).

## Once it is set up

A merge to `main` that touches the apps reaches the phones by itself (`.github/workflows/phone-apps.yml`):

- **Most changes** go to the installed app as an update. Close the app fully and open it twice.
- **Native changes** (an Expo package, the icon, a permission) need a new build, which starts by itself. TestFlight offers it once Apple has processed it.

**Apply migrations to staging before merging.** Otherwise the phones and the website run ahead of the database.

To force a new build: GitHub, **Actions → Phone apps → Run workflow**.

## First time

Apple's certificates need an Apple sign-in in a terminal, once for each app. After that Expo keeps them.

1. Join the Apple Developer Program, and wait until Apple has accepted you.
2. On a computer with this repository, on the latest `main`:

   ```
   pnpm install
   cd apps/customer
   npx eas-cli@28.5.0 login
   npx eas-cli@28.5.0 build --platform ios --profile testflight --auto-submit
   ```

   Sign in with the Apple account, and accept what it suggests: certificate, profile, push key and App Store Connect key. Then the same `build` line in `apps/staff`.

3. Put each app's Apple ID number (App Store Connect → the app → **App Information**) in its `eas.json`, as `submit.testflight.ios.ascAppId`. Builds cannot be submitted without a person there until it is.
4. Make a token at expo.dev (**Account settings → Access tokens**), and save it in GitHub as the repository secret `EXPO_TOKEN` (**Settings → Secrets and variables → Actions**).
5. In App Store Connect, **TestFlight → Internal Testing**, add yourself. Install Apple's TestFlight app on the phone and accept the invitation.

The bundle ids are `ist.stor.customer` and `ist.stor.staff`. They cannot change after the first upload.
