#!/usr/bin/env bash
# Once, by the maintainer: makes the key that signs the Mac app's updates (see docs/RELEASING.md).
#
# - The private key goes to ~/.tauri/friendship-reminder-updater.key (never into the repo), and its
#   password, made up here, into your login Keychain as "friendship-reminder-updater-key-password".
# - Both go to the repository's secrets, TAURI_SIGNING_PRIVATE_KEY and
#   TAURI_SIGNING_PRIVATE_KEY_PASSWORD, for the release workflow (needs `gh auth login`).
# - It prints the public key, which goes in src-tauri/tauri.conf.json (plugins.updater.pubkey).
#
# Losing the private key means installed copies can't take updates any more (they'd need the next
# version downloaded by hand once), so keep a copy of it and its password somewhere safe.
set -euo pipefail
cd "$(dirname "$0")/.."

key="$HOME/.tauri/friendship-reminder-updater.key"
service=friendship-reminder-updater-key-password
if [ -e "$key" ]; then
  # Made before (a run that stopped before the secrets were set, say): set them from what's kept.
  password=$(security find-generic-password -a "$USER" -s "$service" -w) || {
    echo "updater-key: $key exists, but its password isn't in the Keychain ($service)" >&2
    exit 1
  }
  echo "updater-key: $key exists already: setting the repository secrets from it."
else
  mkdir -p "$(dirname "$key")"
  password=$(openssl rand -base64 30 | tr -d '\n')
  # The password is kept first, and read back, so the key is never made with a password that's lost.
  # (Through security's own prompt line, not its arguments, so the process list doesn't show it;
  # tauri's key maker takes it only as an argument, for the moment it runs.)
  printf 'add-generic-password -U -a "%s" -s "%s" -w "%s"\n' "$USER" "$service" "$password" | security -i >/dev/null
  [ "$(security find-generic-password -a "$USER" -s "$service" -w)" = "$password" ] || {
    echo "updater-key: couldn't keep the password in the Keychain (is it locked?)" >&2
    exit 1
  }
  npx tauri signer generate --ci --write-keys "$key" --password "$password" >/dev/null
  echo "updater-key: made $key and kept its password in the Keychain."
fi
printf '%s' "$password" | gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD
gh secret set TAURI_SIGNING_PRIVATE_KEY <"$key"
unset password

echo "updater-key: set both repository secrets."
echo "updater-key: the public key, for src-tauri/tauri.conf.json (plugins.updater.pubkey):"
cat "$key.pub"
echo
