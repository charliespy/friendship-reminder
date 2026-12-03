# What scripts/ios-testflight.sh and scripts/mac-appstore.sh share: reading the settings, checking
# that what's built is what's committed, the build number, and the upload. Source it after setting
# `me` (the script's name, for messages) and cd-ing to the repo root.

die() {
  echo "$me: $*" >&2
  exit 1
}
say() { echo "$me: $*"; }

# load_settings <name>...: reads .env.local at the repo root (git ignores it); what's already set in
# the environment wins over it.
load_settings() {
  [ -f .env.local ] || return 0
  local given name
  given=$(for name in "$@"; do
    if [ -n "${!name+x}" ]; then printf 'export %s=%q\n' "$name" "${!name}"; fi
  done)
  set -a
  . ./.env.local
  set +a
  eval "$given"
}

# require_settings <name>...: each must be set.
require_settings() {
  local name
  for name in "$@"; do
    [ -n "${!name:-}" ] || die "$name isn't set (see docs/RELEASING.md)"
  done
  if [ -n "${APPLE_API_KEY:-}" ] && [ "$(basename "${APPLE_API_KEY_PATH:-}")" != "AuthKey_$APPLE_API_KEY.p8" ]; then
    die "APPLE_API_KEY_PATH must be the file AuthKey_$APPLE_API_KEY.p8"
  fi
  if [ -n "${APPLE_API_KEY_PATH:-}" ] && [ ! -f "$APPLE_API_KEY_PATH" ]; then
    die "APPLE_API_KEY_PATH: no file there"
  fi
}

# Testers get exactly the code in this folder, so it has to be committed (new files too), with the
# npm packages its package-lock.json names.
require_committed() {
  if [ -n "$(git status --porcelain)" ]; then
    die "commit or set aside your changes (and new files) first: testers get exactly what's committed"
  fi
  npm ci --no-audit --no-fund --loglevel=error
  say "building $(git symbolic-ref -q --short HEAD || git describe --tags --always) at $(git rev-parse --short HEAD)"
}

# Each upload needs a build number Apple hasn't seen for this version: by default the time in UTC
# (YYYYMMDDHHMMSS), or FRIENDS_BUILD_NUMBER.
build_number() {
  local build="${FRIENDS_BUILD_NUMBER:-$(date -u +%Y%m%d%H%M%S)}"
  [[ "$build" =~ ^[0-9]+$ ]] || die "FRIENDS_BUILD_NUMBER must be a whole number"
  echo "$build"
}

# upload <ios|macos> <file>: sends it to App Store Connect with the API key.
upload() {
  # altool finds the key by its id in API_PRIVATE_KEYS_DIR.
  API_PRIVATE_KEYS_DIR="$(dirname "$APPLE_API_KEY_PATH")" xcrun altool --upload-app --type "$1" \
    --file "$2" --apiKey "$APPLE_API_KEY" --apiIssuer "$APPLE_API_ISSUER"
}
