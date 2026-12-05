#!/usr/bin/env bash
# Builds the iPhone app for the App Store and uploads it to App Store Connect, where it shows up in
# TestFlight once Apple has processed it (5 to 30 minutes). docs/RELEASING.md has the whole procedure.
#
#   npm run ios:testflight
#
# Reads these from the environment, or else from .env.local at the repo root (which git ignores):
#   FRIENDS_SUPABASE_URL, FRIENDS_SUPABASE_PUBLISHABLE_KEY   the account server, as for the Mac app
#   APPLE_DEVELOPMENT_TEAM                                   the Apple Developer team ID
#   APPLE_API_KEY, APPLE_API_ISSUER                          an App Store Connect API key (Admin) ...
#   APPLE_API_KEY_PATH                                       ... and its AuthKey_<key id>.p8 file
# The key lets Xcode make the App Store certificate and profile itself, and lets altool upload.
#
# Each upload needs a build number Apple hasn't seen for this version: by default the time in UTC
# (YYYYMMDDHHMMSS), or set FRIENDS_BUILD_NUMBER.
#
# Testers get exactly the code in this folder, so it has to be committed: the script stops if there
# are uncommitted changes or new files, installs the npm packages package-lock.json names, and says
# which branch and commit it uploads. (scripts/appstore-common.sh has the parts shared with
# scripts/mac-appstore.sh.)
set -euo pipefail
cd "$(dirname "$0")/.."

me=ios-testflight
. scripts/appstore-common.sh
load_settings FRIENDS_SUPABASE_URL FRIENDS_SUPABASE_PUBLISHABLE_KEY APPLE_DEVELOPMENT_TEAM \
  APPLE_API_KEY APPLE_API_ISSUER APPLE_API_KEY_PATH FRIENDS_BUILD_NUMBER
require_settings FRIENDS_SUPABASE_URL FRIENDS_SUPABASE_PUBLISHABLE_KEY APPLE_DEVELOPMENT_TEAM \
  APPLE_API_KEY APPLE_API_ISSUER APPLE_API_KEY_PATH
require_committed
build=$(build_number)

# The build writes the team, build number and export settings into the Xcode project: put those
# files back after, so none of it lands in a commit.
project=(src-tauri/gen/apple/friends.xcodeproj/project.pbxproj src-tauri/gen/apple/friends_iOS/Info.plist
  src-tauri/gen/apple/ExportOptions.plist)
saved=$(mktemp -d)
for f in "${project[@]}"; do cp "$f" "$saved/$(basename "$f")"; done
restore() {
  for f in "${project[@]}"; do cp "$saved/$(basename "$f")" "$f" || echo "ios-testflight: couldn't put back $f" >&2; done
  rm -rf "$saved"
}
trap restore EXIT

out=src-tauri/gen/apple/build/arm64
rm -f "$out"/*.ipa
npx tauri ios build --export-method app-store-connect --ci \
  --config "{\"bundle\":{\"iOS\":{\"bundleVersion\":\"$build\"}}}"

ipas=("$out"/*.ipa)
if [ "${#ipas[@]}" -ne 1 ] || [ ! -f "${ipas[0]}" ]; then
  die "expected one .ipa in $out"
fi

# A build without the account server can't sign in: don't send that to testers.
# (grep reads to the end: with -q it would stop early and unzip would fail on the closed pipe. And
# LC_ALL=C, or macOS's grep skips bytes that aren't valid UTF-8 and misses it.)
if ! unzip -p "${ipas[0]}" | LC_ALL=C grep -aF "$FRIENDS_SUPABASE_URL" >/dev/null; then
  die "the build doesn't have the account server built in; not uploading"
fi

upload ios "${ipas[0]}"
say "uploaded build $build. It shows up in App Store Connect → TestFlight once Apple has processed it."
