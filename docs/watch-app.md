# Apple Watch app

For customers: find a thing, take it out of its bin, put it back, or move it, from the wrist. It comes inside the iPhone app, so there is one app in the App Store and in TestFlight.

## How it works

- **Take it out** moves a thing from its bin or shelf to the whole place it is in, such as Home. It then shows under **Out now** on the watch, and as loose on the To do page of the iPhone app.
- **Put back in Bin 3** moves it to where it was. Where that is comes from the history of its moves, so it also works for what was taken out on the phone.
- **Move it** lists the places it can go, the last used ones first. **Put something in**, on a place, starts from the other side.
- Things in STOR.IST storage can be found, not moved: getting those back takes a booking.
- **Used last** has the bins and shelves something last went into or came out of, on this watch.
- With more than one address, **I am here now** on the page of a whole place makes it show first whenever they are there. The location stays on the watch. Both the watch app and the iPhone app need the words that ask for it (`targets/watch/Info.plist` and `app.json`), or Apple may not show the question.
- It works by itself on Wi-Fi or mobile data. Without a connection it shows the last list, and a move says that it did not work. Moves are not kept for later, because someone may have moved the thing in the meantime.

## Signing in

Nobody types on the watch. It asks the iPhone app, which gets a one-time token from the `watch-sign-in` function and hands it over. The watch trades it for a session of its own, because two devices cannot share one. Signing out on the phone, or signing in as someone else, signs out the watch and clears its list.

## Where the code is

| Folder                             | What                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------- |
| `apps/customer/targets/watch`      | The watch app, in Swift. `@bacons/apple-targets` puts it in the iPhone app. |
| `apps/customer/modules/watch-link` | The phone's end of the link with the watch                                  |
| `apps/customer/src/lib/watch.ts`   | What the phone answers                                                      |
| `apps/customer/watch-tests`        | Tests in the simulator; `run.sh` on a Mac with Xcode and `xcodegen`         |

`watch_home` in the database gives the watch everything in one call, and `move_own_thing` does every move.

Any change in `targets/watch` needs a new TestFlight build, which the Phone apps job starts by itself. When the version in `app.json` changes, change it in `targets/watch/Info.plist` too: the build stops if they differ.

## The first build

Apple needs a signing profile for the watch app, and only someone signed in to Apple can make it. **Do this before merging to `main`**: until it is done, every automatic build of the iPhone app fails, and testers get no updates.

1. Put the migration and the `watch-sign-in` function on staging.
2. On a computer with this repository:

   ```
   git fetch
   git checkout claude/apple-watch
   pnpm install
   cd apps/customer
   npx eas-cli@28.5.0 build --platform ios --profile testflight --auto-submit
   ```

   Answer yes to logging in to Apple, and to making a profile for `ist.stor.customer.watchkitapp`. Never choose to revoke anything.

3. When TestFlight offers the build, install it on the iPhone. The watch app follows by itself when **Automatic App Install** is on in the iPhone's Watch app; otherwise tap **Install** next to STOR.IST there.
4. Open STOR.IST on the iPhone, then on the watch.
5. Merge.

It needs watchOS 10 or later: Apple Watch Series 4 and newer. Apple also wants screenshots of the watch app before the App Store takes it.
