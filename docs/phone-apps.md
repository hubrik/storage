# Phone apps without a laptop

Expo builds both apps in its cloud and Apple's TestFlight installs them. They use staging and Stripe test cards (the `testflight` profile in each `eas.json`, with Expo's `preview` variables).

## Once it is set up

A merge to `main` that touches the apps reaches the phones by itself (`.github/workflows/phone-apps.yml`):

- **Most changes** go to the installed app as an update. The customer app says **Update ready** above the tabs, with a button that starts it. The staff app has no such button yet: close it fully and open it twice.
- **Native changes** (an Expo package, the icon, a permission) need a new build, which starts by itself. TestFlight offers it once Apple has processed it.

**Apply migrations to staging before merging.** Otherwise the phones and the website run ahead of the database.

To force a new build: GitHub, **Actions → Phone apps → Run workflow**.

## First time

Apple's certificates need an Apple sign-in in a terminal, once for each app. After that Expo keeps them.

1. Join the Apple Developer Program, and wait until Apple has accepted you.
2. Make a token at expo.dev (**Account settings → Access tokens**), and save it in GitHub as the repository secret `EXPO_TOKEN` (**Settings → Secrets and variables → Actions**). Nothing builds from it until step 3 is done.
3. On a computer with this repository, on the latest `main`:

   ```
   pnpm install
   cd apps/customer
   npx eas-cli@28.5.0 login
   npx eas-cli@28.5.0 build --platform ios --profile testflight --auto-submit
   ```

   Sign in with the Apple account. Answer yes to each offer to log in, to generate a certificate, profile or key, and to set up push notifications. **Never choose to revoke anything**: other apps on the same Apple account may use it. Then the same `build` line in `apps/staff`.

   This also makes the app in App Store Connect, and a TestFlight group with the account's admins in it.

4. Put each app's Apple ID number (App Store Connect → the app → **App Information**) in its `eas.json`, as `submit.testflight.ios.ascAppId`. Builds cannot be submitted without a person there until it is.
5. Install Apple's TestFlight app on the phone, signed in with the same Apple account, and accept the invitation.

The bundle ids are `ist.stor.customer` and `ist.stor.staff`. They cannot change after the first upload.
