# Releasing Friendship Reminder

The step-by-step for a maintainer (or a coding agent) cutting a release. The rule for the version
number is in [CONTRIBUTING.md](../CONTRIBUTING.md#releases); `scripts/release.mjs` does the
mechanical parts.

## When

Only when the maintainer asks for a release. Merging a PR never releases by itself: changes pile up
on `main` until then.

## Steps

1. **Start from an up-to-date `main`, with the tags.**

   ```sh
   git switch main && git pull && git fetch --tags
   ```

2. **Plan** (a dry run: it changes nothing).

   ```sh
   npm run release:plan -- --out release-notes.md
   ```

   It prints the last release, the next version and why, and drafts the notes into
   `release-notes.md` (it won't replace a file that is already there; add `--force` for a fresh
   draft). With `npm run`, options go after `--`. If it says there is nothing to release (exit
   code 3), stop and say so; only when the maintainer still wants a release (for example,
   dependency updates only) run it again with `--patch`.

3. **Write the notes.** Edit `release-notes.md` into a short description for people who use the
   app, not for developers:
   - only the headings `### New`, `### Fixed`, `### Changed` and `### Good to know`, in that order,
     each with one plain sentence per change (leave out a heading with nothing under it);
   - no PR numbers, commit hashes, branch names, or changes users can't notice (tests, CI, docs,
     refactoring);
   - write links inline (`[text](url)`): `prepare` refuses `[name]: url` link lines;
   - no personal information (the release page is public):
     `scripts/privacy-scan.sh --stdin < release-notes.md`.

4. **Prepare** the release on a branch:

   ```sh
   git switch -c chore/release-vX.Y.Z
   npm run release:prepare -- X.Y.Z release-notes.md
   rm release-notes.md
   npm run check
   git commit -am "chore(release): vX.Y.Z"
   git push -u origin chore/release-vX.Y.Z
   ```

   This puts the notes at the top of `CHANGELOG.md` and sets the version in `package.json`,
   `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `Cargo.lock`.
   It refuses when a line under `[Unreleased]` is missing from the notes (it would be lost): put
   it in, or add `--drop-unreleased` when the notes already say it in other words.

5. **Open the release PR** titled `chore(release): vX.Y.Z`, with the notes
   (`npm run release:notes -- X.Y.Z`) in its description. The release workflow checks it (the
   version goes up and every file says it) and prints the notes. It starts by itself only when
   the PR changes the app version; otherwise start it by hand and check that run:

   ```sh
   gh workflow run release.yml --ref chore/release-vX.Y.Z
   ```

   Merge the PR once the checks pass. Merge nothing else into `main` while it is open: a change
   merged before it would ship in this release without being in its notes or its version. If
   something did merge, close the release PR, delete its branch
   (`git push origin --delete chore/release-vX.Y.Z`, then `git switch main && git branch -D
   chore/release-vX.Y.Z`), and start again from step 1: `plan` reads the new change and may give
   a different version (your notes are still in the closed PR's description). One exception:
   when it was only Dependabot updating libraries (`chore(deps): …`, which merge by themselves),
   the version doesn't change: if the notes lack "Updated the libraries Friendship Reminder is built on.", add
   it under `### Changed` in the release's `CHANGELOG.md` section on the release branch (and in the
   PR description), push, and carry on.

6. **Tag the release PR's merge commit** on `main`, by its hash (another PR may have merged after
   it), and push the tag:

   ```sh
   git switch main && git pull
   git log --first-parent --format='%H %s' | grep -m1 ' chore(release): vX.Y.Z (#'
   git tag -a vX.Y.Z <the hash it printed> -m "Friendship Reminder vX.Y.Z"
   git push origin vX.Y.Z
   ```

   Only `vX.Y.Z` tags are pushed to this repository; no other tags. The release workflow checks
   the tag (on the release commit, with notes in `CHANGELOG.md`); it builds and publishes nothing.

7. **Build and upload from the tag**, on the Mac set up as below:

   ```sh
   git switch --detach vX.Y.Z
   npm run mac:appstore
   npm run ios:testflight
   git switch main
   ```

   Each sends a build of exactly that commit to App Store Connect (see the sections below).

8. **Send it to the App Store**, in App Store Connect → the app, once the builds show in
   TestFlight and you've tried them there. For each of macOS and iOS: start a new version
   (`X.Y.Z`; **+** next to the platform), choose its build, paste the plain-text notes into
   **What's New in This Version**:

   ```sh
   npm run release:notes -- X.Y.Z --plain
   ```

   and **Add for Review**, then **Submit for Review**. Apple reviews it (usually a day or two),
   then it goes out by itself or when you release it, depending on the version's release option.
   Submitting is always the maintainer's call: a coding agent stops before this step.

## The app's updates

Neither app updates itself (the Mac App Store forbids apps that do): the App Store updates them.
There is no `.dmg`, update file or GitHub Release any more. (The `TAURI_SIGNING_PRIVATE_KEY`,
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`,
`APPLE_SIGNING_IDENTITY`, `APPLE_API_ISSUER`, `APPLE_API_KEY` and `APPLE_API_KEY_PRIVATE_KEY_BASE64`
repository secrets are unused and can be deleted.)

## Setting up the Mac that uploads

Once:

- Everything README.md lists for building the iPhone app, plus `rustup component add llvm-tools`
  (without it the Swift code for Apple's sheets doesn't link for a real iPhone), and
  `rustup target add aarch64-apple-darwin x86_64-apple-darwin` (the Mac build runs on Intel Macs
  too; the script uses rustup's Rust even when another one comes first on `PATH`).
- An App Store Connect API key with **Admin** access (Users and Access → Integrations → App Store
  Connect API → Team Keys). Its `AuthKey_<key id>.p8` file can be downloaded only once: keep it
  outside the repo. Admin lets Xcode make the iPhone app's certificate and profile by itself.
- For the Mac app, in the keychain: an **Apple Distribution** certificate (signs the app) and a
  **Mac Installer Distribution** certificate (signs the `.pkg`; the keychain calls it
  "3rd Party Mac Developer Installer"), from Certificates, Identifiers & Profiles on
  developer.apple.com (or the API). And a **Mac App Store** provisioning profile for
  `io.github.charliespy.friends` with that Apple Distribution certificate: it lets the app use
  Sign in with Apple. Keep it outside the repo; it lasts a year, then make a new one.
- The app's record in App Store Connect needs both platforms (iOS and macOS); it's one app
  (universal purchase).
- In `.env.local` at the repo root (git ignores it), next to the Supabase settings:

  ```sh
  APPLE_DEVELOPMENT_TEAM=<team id>        # Membership details on developer.apple.com
  APPLE_API_KEY=<key id>
  APPLE_API_ISSUER=<issuer id>            # above the list of keys
  APPLE_API_KEY_PATH=<folder>/AuthKey_<key id>.p8
  MAC_PROVISIONING_PROFILE=<folder>/<name>.provisionprofile
  ```

## A TestFlight build

Test builds go to TestFlight by hand, whenever the maintainer wants one: they don't need a
release, a tag or a version change. On a branch or `main`, with nothing uncommitted:

- **Mac:** `npm run mac:appstore`. It builds the app for both Intel and Apple silicon, runs it in
  the App Sandbox with `src-tauri/AppStore.entitlements` (plus the two entitlements that name the
  team, filled in from `.env.local`), puts the profile in it, signs it, checks it, wraps it in a
  signed `.pkg`, and uploads that. `FRIENDS_NO_UPLOAD=1` stops before the upload.
- **iPhone:** `npm run ios:testflight`. It builds the app for the App Store, signs it, and
  uploads it.

The build number is the time in UTC (`YYYYMMDDHHMMSS`), so each upload is new to Apple; the
version is the one in the files. Apple processes it in 5 to 30 minutes, then it shows in App Store
Connect → the app → **TestFlight**. Testers in an **Internal Testing** group get it in the
TestFlight app on their Mac or iPhone. Internal testing needs no review; a build lasts 90 days.
`npm run release:notes -- X.Y.Z --plain` gives text for **What to Test**.

The app uses encryption only to secure its HTTPS connections (to the account server), which is
exempt from export rules, so it says `ITSAppUsesNonExemptEncryption` is `false` and App Store
Connect asks no export questions. Revisit this if the app ever encrypts anything else.

## How the script reads the history

`plan` reads one commit per merged PR: the squash-merge commits on `main` (`feat: … (#12)`) since
the last `vX.Y.Z` tag. A commit undone by GitHub's revert button (`Revert "feat: … (#12)"`) is
left out together with its revert; reverting that revert (or `Reapply "…"`) brings it back. A
released change that was reverted and then restored since the last release counts as no change. PRs
are squash-merged, so this is every change; a PR merged with a merge commit would show up only as
"Merge pull request …", which isn't a conventional commit and is left out. Before the first
release there is no tag, so the notes come from `[Unreleased]` alone.

## When something goes wrong

- **The tag is wrong** (it isn't on the release PR's merge commit, or doesn't match the version
  in the files): the release workflow fails on it, and the tag would block every later `plan`.
  If nothing was sent for review from it, only the maintainer deletes it
  (`git push origin :refs/tags/vX.Y.Z`, then `git tag -d vX.Y.Z`; other clones run
  `git tag -d vX.Y.Z` too), and then the right commit is tagged as in step 6. This is the one time
  a tag already on GitHub is removed.
- **A build is wrong** (it fails on upload, or misbehaves in TestFlight): fix it on `main` with a
  normal PR, then release the next patch version (`npm run release:plan -- --patch` when the fix
  is not a `fix:`). Its notes must also carry everything in the version that never reached the App
  Store, since nobody has seen it: copy those lines into the new notes. Never move or re-push a tag
  that is already on GitHub.
- **Apple rejects it in review:** fix what they ask on `main`, and release the next patch version
  the same way. A rejection about the listing alone (screenshots, description) needs no new build.
