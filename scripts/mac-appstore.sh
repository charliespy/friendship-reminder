#!/usr/bin/env bash
# Builds the Mac app for the Mac App Store and uploads it to App Store Connect, where it shows up in
# TestFlight once Apple has processed it (5 to 30 minutes). docs/RELEASING.md has the whole procedure.
#
#   npm run mac:appstore
#
# Reads these from the environment, or else from .env.local at the repo root (which git ignores):
#   FRIENDS_SUPABASE_URL, FRIENDS_SUPABASE_PUBLISHABLE_KEY   the account server
#   APPLE_DEVELOPMENT_TEAM                                   the Apple Developer team ID
#   APPLE_API_KEY, APPLE_API_ISSUER                          an App Store Connect API key ...
#   APPLE_API_KEY_PATH                                       ... and its AuthKey_<key id>.p8 file
#   MAC_PROVISIONING_PROFILE                                 the app's Mac App Store profile
# and needs two certificates in the keychain: "Apple Distribution" (signs the app) and "3rd Party
# Mac Developer Installer" (Apple's name for Mac Installer Distribution; signs the .pkg).
#
# Each upload needs a build number Apple hasn't seen for this version: by default the time in UTC
# (YYYYMMDDHHMMSS), or set FRIENDS_BUILD_NUMBER. Set FRIENDS_NO_UPLOAD=1 to build and check the .pkg
# without uploading it.
#
# Testers get exactly the code in this folder, so it has to be committed: the script stops if there
# are uncommitted changes or new files, installs the npm packages package-lock.json names, and says
# which branch and commit it uploads. (scripts/appstore-common.sh has the parts shared with
# scripts/ios-testflight.sh.)
set -euo pipefail
cd "$(dirname "$0")/.."

me=mac-appstore
. scripts/appstore-common.sh
load_settings FRIENDS_SUPABASE_URL FRIENDS_SUPABASE_PUBLISHABLE_KEY APPLE_DEVELOPMENT_TEAM \
  APPLE_API_KEY APPLE_API_ISSUER APPLE_API_KEY_PATH MAC_PROVISIONING_PROFILE FRIENDS_BUILD_NUMBER \
  FRIENDS_NO_UPLOAD
require_settings FRIENDS_SUPABASE_URL FRIENDS_SUPABASE_PUBLISHABLE_KEY APPLE_DEVELOPMENT_TEAM \
  APPLE_API_KEY APPLE_API_ISSUER APPLE_API_KEY_PATH MAC_PROVISIONING_PROFILE
[ -f "$MAC_PROVISIONING_PROFILE" ] || die "MAC_PROVISIONING_PROFILE: no file there"

# The App Store build runs on Intel Macs too, so it needs Rust for both: rustup's, with both
# targets (a Rust from Homebrew, say, earlier on PATH, has only this Mac's).
if command -v rustup >/dev/null; then
  PATH="$(dirname "$(rustup which cargo)"):$PATH"
fi
for target in aarch64-apple-darwin x86_64-apple-darwin; do
  [ -d "$(rustc --print target-libdir --target "$target" 2>/dev/null)" ] ||
    die "Rust can't build for $target: rustup target add $target"
done

build=$(build_number)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# The profile has to be the Mac App Store one for this app and team, still valid: Sign in with
# Apple and TestFlight both check it. (A development profile lists devices; a Developer ID one
# says it's for all devices.) It names the Apple Distribution certificates it accepts.
security cms -D -i "$MAC_PROVISIONING_PROFILE" >"$work/profile.plist" 2>/dev/null ||
  die "MAC_PROVISIONING_PROFILE isn't a provisioning profile"
app_id="$APPLE_DEVELOPMENT_TEAM.io.github.charliespy.friends"
profile_certs=$(APP_ID="$app_id" python3 -I - "$work/profile.plist" <<'EOF'
import datetime, hashlib, os, plistlib, sys
p = plistlib.load(open(sys.argv[1], "rb"))
def no(why):
    sys.exit(f"mac-appstore: MAC_PROVISIONING_PROFILE {why}")
if p.get("Entitlements", {}).get("com.apple.application-identifier") != os.environ["APP_ID"]:
    no("isn't for io.github.charliespy.friends and this team")
if "ProvisionedDevices" in p or p.get("ProvisionsAllDevices"):
    no("isn't a Mac App Store profile (it's for development or Developer ID)")
if p["ExpirationDate"].replace(tzinfo=datetime.timezone.utc) <= datetime.datetime.now(datetime.timezone.utc):
    no(f"expired on {p['ExpirationDate']:%Y-%m-%d}: make a new one (docs/RELEASING.md)")
if p.get("Entitlements", {}).get("com.apple.developer.applesignin") is None:
    no("doesn't allow Sign in with Apple: turn it on for the app ID, then make a new profile")
certs = p.get("DeveloperCertificates", [])
if not certs:
    no("names no certificates")
for der in certs:
    print(hashlib.sha1(der).hexdigest().upper())
EOF
) || exit 1

# The two certificates, by fingerprint (a renewed certificate has the same name as the old one):
# the Apple Distribution one the profile accepts, and a Mac Installer Distribution one.
identities() {
  security find-identity -v "$@" |
    sed -nE "s/^ *[0-9]+\) ([0-9A-F]{40}) \"(.*)\"$/\1 \2/p" | grep -F "($APPLE_DEVELOPMENT_TEAM)" || true
}
app_identity=$(identities -p codesigning | grep -E '^[0-9A-F]{40} Apple Distribution: ' |
  grep -F -f <(printf '%s\n' "$profile_certs") | head -1 | cut -d' ' -f1 || true)
pkg_identity=$(identities | grep -E '^[0-9A-F]{40} (3rd Party Mac Developer Installer|Mac Installer Distribution): ' |
  head -1 | cut -d' ' -f1 || true)
[ -n "$app_identity" ] ||
  die "no Apple Distribution certificate in the keychain that the profile accepts (see docs/RELEASING.md)"
[ -n "$pkg_identity" ] || die "no Mac Installer Distribution certificate for the team in the keychain (see docs/RELEASING.md)"

# Last of the checks, as it reinstalls the npm packages.
require_committed

# The app's entitlements, plus the two that tie it to the team and the profile (they name the team,
# so they're filled in here rather than kept in the repo).
entitlements="$work/AppStore.entitlements"
cp src-tauri/AppStore.entitlements "$entitlements"
/usr/libexec/PlistBuddy -c "Add :com.apple.application-identifier string $app_id" \
  -c "Add :com.apple.developer.team-identifier string $APPLE_DEVELOPMENT_TEAM" "$entitlements" >/dev/null

overrides=$(
  ENTITLEMENTS="$entitlements" PROFILE="$MAC_PROVISIONING_PROFILE" BUILD="$build" IDENTITY="$app_identity" node -e '
    const e = process.env;
    console.log(JSON.stringify({ bundle: { macOS: {
      entitlements: e.ENTITLEMENTS,
      files: { "embedded.provisionprofile": e.PROFILE },
      bundleVersion: e.BUILD,
      signingIdentity: e.IDENTITY,
    } } }));'
)

# Without the App Store Connect key in its environment, Tauri doesn't try to notarize (App Store
# builds aren't notarized; Apple checks them on upload instead). And without the signing settings
# Tauri also reads, nothing but the certificate picked above signs the app.
env -u APPLE_API_KEY -u APPLE_API_ISSUER -u APPLE_API_KEY_PATH -u APPLE_ID -u APPLE_PASSWORD -u APPLE_TEAM_ID \
  -u APPLE_SIGNING_IDENTITY -u APPLE_CERTIFICATE -u APPLE_CERTIFICATE_PASSWORD \
  npx tauri build --ci --target universal-apple-darwin --features app-store \
  --config src-tauri/tauri.appstore.conf.json --config "$overrides"

app="target/universal-apple-darwin/release/bundle/macos/Friendship Reminder.app"
[ -d "$app" ] || die "expected $app"

# Check what Apple and testers will get before sending it.
codesign --verify --strict --deep "$app" || die "the app's signature doesn't check out"
codesign -d --verbose=2 "$app" 2>&1 | grep -E "^Authority=Apple Distribution: .*\($APPLE_DEVELOPMENT_TEAM\)$" >/dev/null ||
  die "the app isn't signed with the team's Apple Distribution certificate"
signed=$(codesign -d --entitlements :- "$app" 2>/dev/null)
for key in com.apple.security.app-sandbox com.apple.developer.applesignin com.apple.application-identifier; do
  printf '%s\n' "$signed" | grep -F "<key>$key</key>" >/dev/null || die "the app was signed without $key"
done
cmp -s "$app/Contents/embedded.provisionprofile" "$MAC_PROVISIONING_PROFILE" || die "the profile isn't in the app"
{ lipo "$app/Contents/MacOS/friends" -verify_arch x86_64 && lipo "$app/Contents/MacOS/friends" -verify_arch arm64; } || die "the app isn't built for both Intel and Apple silicon"
# A build without the account server can't sign in: don't send that to testers. (LC_ALL=C, or
# macOS's grep skips bytes that aren't valid UTF-8 and misses it.)
LC_ALL=C grep -aqF "$FRIENDS_SUPABASE_URL" "$app/Contents/MacOS/friends" ||
  die "the build doesn't have the account server built in; not uploading"

version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")
pkg="target/universal-apple-darwin/release/bundle/Friendship Reminder_${version}_${build}.pkg"
rm -f target/universal-apple-darwin/release/bundle/*.pkg
productbuild --component "$app" /Applications --sign "$pkg_identity" "$pkg"
say "built $pkg (version $version, build $build)"

if [ "${FRIENDS_NO_UPLOAD:-}" = 1 ]; then
  say "FRIENDS_NO_UPLOAD is set: not uploading"
  exit 0
fi
upload macos "$pkg"
say "uploaded build $build. It shows up in App Store Connect → TestFlight once Apple has processed it."
